-- The chosen payment method decides who collects the money.
--   Cash, returned by courier -> the courier collects and it is recorded when
--                                they mark the device delivered.
--   Cash, no courier          -> the technician holds it.
--   Online                    -> nobody collects; the device is not sent back
--                                while money is still due.

-- The method is only reliable if it cannot change after confirmation.
create or replace function public.guard_order_payment_method()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.is_direct_api_write()
     and old.status not in ('pending', 'awaiting_payment')
     and not public.is_admin(auth.uid()) then
    raise exception 'forbidden: payment method is locked after confirmation' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_order_payment_method_trg on public.orders;
create trigger guard_order_payment_method_trg before update on public.orders
  for each row when (new.payment_method is distinct from old.payment_method)
  execute function public.guard_order_payment_method();

create or replace function public._is_cash_order(o public.orders)
returns boolean language sql immutable set search_path = '' as $$
  select lower(coalesce(o.payment_method, 'cod')) in ('cod', 'cash');
$$;
revoke all on function public._is_cash_order(public.orders) from public, anon, authenticated;

create or replace function public.advance_delivery_task(p_task_id uuid, p_next_status text)
returns public.delivery_tasks
language plpgsql security definer
set search_path = ''
as $$
declare
  v_task public.delivery_tasks%rowtype;
  v_order public.orders%rowtype;
  v_expected text;
  v_due numeric;
begin
  v_expected := case p_next_status
    when 'picked_up' then 'accepted'
    when 'delivered' then 'picked_up'
    else null
  end;
  if v_expected is null then
    raise exception 'invalid_transition';
  end if;

  update public.delivery_tasks
    set status = p_next_status,
        picked_up_at = case when p_next_status = 'picked_up' then now() else picked_up_at end,
        delivered_at = case when p_next_status = 'delivered' then now() else delivered_at end
    where id = p_task_id
      and courier_id = auth.uid()
      and status = v_expected
    returning * into v_task;
  if v_task.id is null then
    raise exception 'invalid_task_state';
  end if;

  -- Cash on delivery: handing the device back means the courier was paid.
  if v_task.task_type = 'return' and p_next_status = 'delivered' then
    select * into v_order from public.orders where id = v_task.order_id for update;
    v_due := round(public.order_customer_total(v_order) - coalesce(v_order.amount_paid, 0), 2);
    if public._is_cash_order(v_order) and v_due > 0
       and v_order.status not in ('cancelled', 'rejected', 'expired') then
      insert into public.payments (order_id, user_id, provider, amount, currency, status, metadata)
      values (v_order.id, v_order.user_id, 'cod', v_due, 'SAR', 'succeeded',
              jsonb_build_object('recorded_by', auth.uid(), 'collected_by', 'courier',
                                 'delivery_task_id', v_task.id));
      update public.orders
        set amount_paid = coalesce(amount_paid, 0) + v_due,
            amount_paid_at = now(),
            payment_status = 'paid',
            updated_at = now()
        where id = v_order.id;
    end if;
  end if;
  return v_task;
end;
$$;

create or replace function public.create_return_delivery_task(p_order_id uuid)
returns public.delivery_tasks
language plpgsql security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_task public.delivery_tasks%rowtype;
  v_customer_name text;
  v_tech_name text;
  v_tech_phone text;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or v_order.technician_id is distinct from auth.uid() then
    raise exception 'not_order_technician';
  end if;
  if coalesce(v_order.fulfillment_type, v_order.service_type) not in ('pickup', 'pickup_delivery') then
    raise exception 'order_not_pickup';
  end if;
  if v_order.status not in ('testing', 'delivering') then
    raise exception 'order_not_ready_for_return';
  end if;
  if not public._is_cash_order(v_order)
     and public.order_customer_total(v_order) - coalesce(v_order.amount_paid, 0) > 0.01 then
    raise exception 'payment_required';
  end if;

  select name into v_customer_name from public.users where id = v_order.user_id;
  select u.name, u.phone into v_tech_name, v_tech_phone
    from public.users u
    where u.id = v_order.technician_id;

  insert into public.delivery_tasks (
    order_id, task_type, status,
    pickup_contact_name, pickup_contact_phone,
    dropoff_address, dropoff_latitude, dropoff_longitude,
    dropoff_contact_name, dropoff_contact_phone, notes
  ) values (
    p_order_id, 'return', 'available',
    v_tech_name, v_tech_phone,
    v_order.address, v_order.latitude, v_order.longitude,
    v_customer_name, v_order.customer_phone,
    'Collect the repaired device from the technician and return it to the customer.'
  )
  on conflict (order_id, task_type) do nothing
  returning * into v_task;

  if v_task.id is null then
    select * into v_task from public.delivery_tasks
    where order_id = p_order_id and task_type = 'return';
  end if;
  return v_task;
end;
$$;

create or replace function public._settle_technician_wallet(p_order_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_rate numeric;
  v_price numeric;
  v_total numeric;
  v_commission numeric;
  v_held numeric;
  v_cash numeric;
  v_earning numeric;
  v_fees numeric;
  v_diff numeric;
  v_ref text := left(p_order_id::text, 8);
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.status <> 'completed' or v_order.technician_id is null then
    return;
  end if;
  v_price := round(coalesce(v_order.accepted_offer_amount, v_order.final_price, v_order.estimated_price), 2);
  if v_price is null or v_price <= 0 then
    return;
  end if;
  v_total := public.order_customer_total(v_order);

  -- Commission is charged once, at the rate in force on completion.
  if not exists (select 1 from public.technician_wallet_entries
                 where order_id = p_order_id and kind = 'platform_commission') then
    select (value #>> '{}')::numeric into v_rate
      from public.platform_settings where key = 'platform_commission_rate';
    v_rate := coalesce(v_rate, 0.20);
    v_commission := round(v_price * v_rate, 2);
    if v_commission > 0 then
      insert into public.technician_wallet_entries (technician_id, order_id, amount, kind, description)
      values (v_order.technician_id, p_order_id, -v_commission, 'platform_commission',
              'عمولة المنصة ' || round(v_rate * 100)::int || '% — طلب #' || v_ref
              || ' — السعر: ' || v_price || ' ريال');
    end if;
  end if;

  -- Held by the platform: online payments, and cash its courier collected.
  select coalesce(sum(p.amount) filter (where not x.by_technician), 0),
         coalesce(sum(p.amount) filter (where x.by_technician), 0)
    into v_held, v_cash
    from public.payments p
    cross join lateral (select p.metadata ->> 'collected_by' is distinct from 'courier'
      and (lower(p.provider) in ('cod', 'cash')
           or p.metadata ->> 'recorded_by' is not distinct from v_order.technician_id::text)
      as by_technician) x
    where p.order_id = p_order_id and p.status = 'succeeded';
  -- On a cash order, whatever the platform did not receive is with the technician.
  if public._is_cash_order(v_order) then
    v_cash := greatest(0, v_total - v_held);
  end if;

  v_earning := least(v_price, v_held);
  -- Cash beyond the technician's own price belongs to the platform. Less than
  -- it means a discount, refunded only once the customer has paid in full.
  v_fees := v_cash - (v_price - v_earning);
  if v_fees < 0 and v_held + v_cash + 0.01 < v_total then
    v_fees := 0;
  end if;

  select v_earning - coalesce(sum(amount), 0) into v_diff
    from public.technician_wallet_entries where order_id = p_order_id and kind = 'job_earning';
  if v_diff <> 0 then
    insert into public.technician_wallet_entries (technician_id, order_id, amount, kind, description)
    values (v_order.technician_id, p_order_id, v_diff, 'job_earning',
            'إيراد طلب #' || v_ref || ' — مدفوع للمنصة: ' || v_earning || ' ريال');
  end if;

  select -v_fees - coalesce(sum(amount), 0) into v_diff
    from public.technician_wallet_entries where order_id = p_order_id and kind = 'platform_fees';
  if v_diff <> 0 then
    insert into public.technician_wallet_entries (technician_id, order_id, amount, kind, description)
    values (v_order.technician_id, p_order_id, v_diff, 'platform_fees',
            case when v_diff < 0 then 'توصيل وإضافات محصّلة نقدًا للمنصة — طلب #'
                 else 'تعويض خصم العميل من المنصة — طلب #' end || v_ref);
  end if;
end;
$$;
