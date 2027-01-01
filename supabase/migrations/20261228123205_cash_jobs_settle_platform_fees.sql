-- Cash jobs: also settle the delivery fee and add-ons the technician collected.
--
-- The customer hands the technician the full total. Delivery, accessories and
-- protection are platform revenue, so they are charged next to the commission.
-- Discount codes are funded by the platform and reduce that charge.
--
-- Only cash that was recorded counts: an order can complete through the courier
-- handoff without the technician collecting anything. A payment recorded after
-- completion settles the difference.

alter table public.technician_wallet_entries
  drop constraint if exists technician_wallet_entries_kind_check;
alter table public.technician_wallet_entries
  add constraint technician_wallet_entries_kind_check check (kind in (
    'job_earning', 'inspection_fee', 'platform_commission', 'platform_fees',
    'withdrawal', 'adjustment'));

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

  -- Money the platform received, and cash in the technician's hands. Not
  -- orders.payment_method: the customer can edit that.
  select coalesce(sum(p.amount) filter (where not x.by_technician), 0),
         coalesce(sum(p.amount) filter (where x.by_technician), 0)
    into v_held, v_cash
    from public.payments p
    cross join lateral (select lower(p.provider) in ('cod', 'cash')
      or p.metadata ->> 'recorded_by' is not distinct from v_order.technician_id::text as by_technician) x
    where p.order_id = p_order_id and p.status = 'succeeded';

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
revoke all on function public._settle_technician_wallet(uuid) from public, anon, authenticated;

create or replace function public.fn_auto_credit_technician()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    perform public._settle_technician_wallet(new.id);
  end if;
  return new;
end;
$$;

create or replace function public.fn_settle_wallet_on_payment()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  -- Does nothing until the order is completed.
  if new.order_id is not null then
    perform public._settle_technician_wallet(new.order_id);
  end if;
  return new;
end;
$$;
revoke all on function public.fn_settle_wallet_on_payment() from public, anon, authenticated;
drop trigger if exists settle_wallet_on_payment_trg on public.payments;
create trigger settle_wallet_on_payment_trg after insert or update of status, amount on public.payments
  for each row execute function public.fn_settle_wallet_on_payment();
