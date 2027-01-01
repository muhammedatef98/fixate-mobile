-- Local test for the technician wallet settlement. Run with supabase/tests/run.sh.
\set ON_ERROR_STOP on
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to authenticated;
create table public.users (id uuid, name text, phone text);
create function public.is_admin(uid uuid) returns boolean language sql as $$ select false $$;
create function public.is_direct_api_write() returns boolean language sql stable as $$
  select current_user in ('authenticated', 'anon');
$$;
create table public.orders (id uuid primary key default gen_random_uuid(), label text, technician_id uuid,
  status text default 'delivering', accepted_offer_amount numeric, final_price numeric, estimated_price numeric,
  fees numeric default 0, discount_amount numeric default 0, payment_method text default 'cod',
  user_id uuid default '00000000-0000-0000-0000-000000000001', amount_paid numeric default 0, amount_paid_at timestamptz,
  payment_status text default 'unpaid', updated_at timestamptz, fulfillment_type text default 'pickup', service_type text,
  address text, latitude numeric, longitude numeric, customer_phone text);
create table public.delivery_tasks (id uuid primary key default gen_random_uuid(), order_id uuid, task_type text, status text,
  courier_id uuid, picked_up_at timestamptz, delivered_at timestamptz, pickup_contact_name text, pickup_contact_phone text,
  dropoff_address text, dropoff_latitude numeric, dropoff_longitude numeric, dropoff_contact_name text,
  dropoff_contact_phone text, notes text, unique (order_id, task_type));
create table public.payments (order_id uuid, provider text, amount numeric, status text, metadata jsonb, user_id uuid, currency text);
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
\ir ../migrations/20261228124059_payment_method_decides_collection.sql
\ir ../migrations/20261228124059_payment_method_decides_collection.sql
create trigger t after update on public.orders for each row execute function public.fn_auto_credit_technician();

\set tech '00000000-0000-0000-0000-000000000002'
insert into public.orders (label, technician_id, accepted_offer_amount, estimated_price, fees, discount_amount) values
  ('cash', :'tech', 100, 350, 0, 0), ('cash_fees', :'tech', 80, 120, 200, 0),
  ('cash_discount', :'tech', 100, 100, 20, 50), ('unpaid', :'tech', 100, 100, 20, 0),
  ('unpaid_discount', :'tech', 100, 100, 0, 30), ('online', :'tech', 100, 100, 30, 0),
  ('deposit', :'tech', 100, 100, 30, 0), ('self_recorded', :'tech', 100, 100, 10, 0),
  ('failed', :'tech', 100, 100, 20, 0), ('courier', :'tech', 70, 70, 20, 0),
  ('courier_discount', :'tech', 100, 100, 0, 50), ('card_unpaid', :'tech', 100, 100, 20, 0), ('late', :'tech', 100, 100, 20, 0), ('no_tech', null, 100, 100, 20, 0);
update public.orders set payment_method = 'card'
  where label in ('online', 'deposit', 'self_recorded', 'failed', 'card_unpaid');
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
-- A courier returning a cash order collects what is due, exactly once.
\set courier '00000000-0000-0000-0000-000000000003'
insert into public.delivery_tasks (order_id, task_type, status, courier_id)
  select id, 'return', 'picked_up', :'courier' from public.orders where label in ('courier', 'courier_discount', 'online');
insert into public.delivery_tasks (order_id, task_type, status, courier_id)
  select id, 'pickup', 'picked_up', :'courier' from public.orders where label = 'cash';
select set_config('request.jwt.claim.sub', :'courier', false) \g /dev/null
select public.advance_delivery_task(id, 'delivered') from public.delivery_tasks \g /dev/null
do $$ begin
  if (select array_agg(o.label || p.amount::text order by o.label) from public.payments p join public.orders o on o.id = p.order_id
      where p.metadata ->> 'collected_by' = 'courier') is distinct from array['courier90.00', 'courier_discount50.00'] then
    raise exception 'FAIL: courier cash recorded wrongly';
  end if;
  if exists (select 1 from public.orders where label like 'courier%' and payment_status <> 'paid') then
    raise exception 'FAIL: courier order not marked paid';
  end if;
end $$;
-- An unpaid online order cannot be sent back; a cash one can.
select set_config('request.jwt.claim.sub', :'tech', false) \g /dev/null
do $$ begin
  begin
    perform public.create_return_delivery_task(id) from public.orders where label = 'card_unpaid';
    raise exception 'FAIL: unpaid online order returned';
  exception when raise_exception then
    if sqlerrm <> 'payment_required' then raise; end if;
  end;
  perform public.create_return_delivery_task(id) from public.orders where label = 'unpaid';
end $$;
-- The method is locked once the order is confirmed.
grant usage on schema public to authenticated;
grant select, update on public.orders to authenticated;
set role authenticated;
do $$ begin
  begin
    update public.orders set payment_method = 'card' where label = 'cash';
    raise exception 'FAIL: payment method changed after confirmation';
  exception when insufficient_privilege then
    if sqlerrm not like '%locked%' then raise; end if;
  end;
end $$;
reset role;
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
  -- Expected = technician's share (price - 20%) minus the cash he holds. A cash
  -- order without a courier counts as collected by him.
  for r in
    select x.label, x.expected, coalesce(sum(e.amount), 0) actual
    from (values ('cash', -20), ('cash_fees', -216), ('cash_discount', 10), ('unpaid', -40),
                 ('unpaid_discount', 10), ('courier', 56), ('courier_discount', 80), ('card_unpaid', -20), ('online', 80), ('deposit', 0), ('self_recorded', -30),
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
