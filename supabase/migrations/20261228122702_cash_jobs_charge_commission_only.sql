-- Cash jobs: the technician keeps the cash, so the wallet only owes commission.
--
-- The job price is credited only for money the platform itself received. Cash,
-- and any payment the technician recorded, is already in the technician's hands.
-- This deliberately ignores orders.payment_method, which the customer can edit.
--
-- An online gateway that can settle AFTER completion must add its own
-- job_earning entry; none exists today.
create or replace function public.fn_auto_credit_technician()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_rate numeric;
  v_price numeric;
  v_commission numeric;
  v_platform_held numeric;
  v_ref text := left(new.id::text, 8);
begin
  if new.status <> 'completed' or old.status = 'completed' or new.technician_id is null then
    return new;
  end if;

  v_price := round(coalesce(new.accepted_offer_amount, new.final_price, new.estimated_price), 2);
  if v_price is null or v_price <= 0 then
    return new;
  end if;
  if exists (select 1 from public.technician_wallet_entries
             where order_id = new.id and kind in ('job_earning', 'platform_commission')) then
    return new;
  end if;

  select (value #>> '{}')::numeric into v_rate
    from public.platform_settings where key = 'platform_commission_rate';
  v_rate := coalesce(v_rate, 0.20);
  v_commission := round(v_price * v_rate, 2);

  select coalesce(sum(p.amount), 0) into v_platform_held
    from public.payments p
    where p.order_id = new.id
      and p.status = 'succeeded'
      and lower(p.provider) not in ('cod', 'cash')
      and p.metadata ->> 'recorded_by' is distinct from new.technician_id::text;
  v_platform_held := least(v_price, v_platform_held);

  if v_platform_held > 0 then
    insert into public.technician_wallet_entries (technician_id, order_id, amount, kind, description)
    values (new.technician_id, new.id, v_platform_held, 'job_earning',
            'إيراد طلب #' || v_ref || ' — مدفوع للمنصة: ' || v_platform_held || ' ريال');
  end if;
  if v_commission > 0 then
    insert into public.technician_wallet_entries (technician_id, order_id, amount, kind, description)
    values (new.technician_id, new.id, -v_commission, 'platform_commission',
            'عمولة المنصة ' || round(v_rate * 100)::int || '% — طلب #' || v_ref
            || ' — السعر: ' || v_price || ' ريال');
  end if;
  return new;
end;
$$;
