-- Local test for the technician wallet settlement. Run with supabase/tests/run.sh.
\set ON_ERROR_STOP on
create table public.orders (id uuid primary key default gen_random_uuid(), label text, technician_id uuid,
  status text default 'delivering', accepted_offer_amount numeric, final_price numeric, estimated_price numeric,
  fees numeric default 0, discount_amount numeric default 0);
create table public.payments (order_id uuid, provider text, amount numeric, status text, metadata jsonb);
create table public.technician_wallet_entries (technician_id uuid, order_id uuid, amount numeric, kind text, description text);
create table public.platform_settings (key text, value jsonb);
insert into public.platform_settings values ('platform_commission_rate', '0.2');
-- Stand-in for the live function: price + delivery and add-ons - discount.
create function public.order_customer_total(o public.orders) returns numeric language sql stable as $$
  select greatest(0, coalesce(o.accepted_offer_amount, o.final_price, o.estimated_price, 0) + o.fees - o.discount_amount);
$$;
\ir ../migrations/20261228122702_cash_jobs_charge_commission_only.sql
\ir ../migrations/20261228123205_cash_jobs_settle_platform_fees.sql
\ir ../migrations/20261228123205_cash_jobs_settle_platform_fees.sql
create trigger t after update on public.orders for each row execute function public.fn_auto_credit_technician();

\set tech '00000000-0000-0000-0000-000000000002'
insert into public.orders (label, technician_id, accepted_offer_amount, estimated_price, fees, discount_amount) values
  ('cash', :'tech', 100, 350, 0, 0), ('cash_fees', :'tech', 80, 120, 200, 0),
  ('cash_discount', :'tech', 100, 100, 20, 50), ('unpaid', :'tech', 100, 100, 20, 0),
  ('unpaid_discount', :'tech', 100, 100, 0, 30), ('online', :'tech', 100, 100, 30, 0),
  ('deposit', :'tech', 100, 100, 30, 0), ('self_recorded', :'tech', 100, 100, 10, 0),
  ('failed', :'tech', 100, 100, 20, 0), ('late', :'tech', 100, 100, 20, 0), ('no_tech', null, 100, 100, 20, 0);
insert into public.payments
  select o.id, p.provider, p.amount, p.status, p.metadata from (values
    ('cash', 'cod', 100, 'succeeded', jsonb_build_object('recorded_by', :'tech')),
    ('cash_fees', 'cod', 280, 'succeeded', jsonb_build_object('recorded_by', :'tech')),
    ('cash_discount', 'cod', 70, 'succeeded', jsonb_build_object('recorded_by', :'tech')),
    ('online', 'card', 130, 'succeeded', null),
    ('deposit', 'card', 50, 'succeeded', '{}'),
    ('deposit', 'cash', 80, 'succeeded', jsonb_build_object('recorded_by', :'tech')),
    ('self_recorded', 'bank', 110, 'succeeded', jsonb_build_object('recorded_by', :'tech')),
    ('failed', 'card', 120, 'failed', null)
  ) p(label, provider, amount, status, metadata) join public.orders o using (label);
do $$ begin
  if exists (select 1 from public.technician_wallet_entries) then
    raise exception 'FAIL: settled before completion';
  end if;
end $$;
update public.orders set status = 'completed';
-- Reopening and completing again must not charge twice.
update public.orders set status = 'repairing';
update public.orders set status = 'completed';
-- Cash recorded after completion is settled then.
insert into public.payments select id, 'cod', 120, 'succeeded', jsonb_build_object('recorded_by', :'tech')
  from public.orders where label = 'late';

do $$
declare r record;
begin
  -- Expected = technician's share (price - 20%) minus the cash he holds;
  -- unpaid orders owe the commission only.
  for r in
    select x.label, x.expected, coalesce(sum(e.amount), 0) actual
    from (values ('cash', -20), ('cash_fees', -216), ('cash_discount', 10), ('unpaid', -20),
                 ('unpaid_discount', -20), ('online', 80), ('deposit', 0), ('self_recorded', -30),
                 ('failed', -20), ('late', -40), ('no_tech', 0)) x(label, expected)
    join public.orders o using (label)
    left join public.technician_wallet_entries e on e.order_id = o.id
    group by 1, 2
  loop
    if r.actual <> r.expected then
      raise exception 'FAIL %: expected %, got %', r.label, r.expected, r.actual;
    end if;
  end loop;
end $$;
\echo 'technician_wallet: all checks passed'
