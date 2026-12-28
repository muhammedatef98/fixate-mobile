-- Local test for the technician wallet trigger. Run with supabase/tests/run.sh.
\set ON_ERROR_STOP on
create table public.orders (id uuid primary key default gen_random_uuid(), label text, technician_id uuid,
  status text default 'delivering', accepted_offer_amount numeric, final_price numeric, estimated_price numeric);
create table public.payments (order_id uuid, provider text, amount numeric, status text, metadata jsonb);
create table public.technician_wallet_entries (technician_id uuid, order_id uuid, amount numeric, kind text, description text);
create table public.platform_settings (key text, value jsonb);
insert into public.platform_settings values ('platform_commission_rate', '0.2');
\ir ../migrations/20261228122702_cash_jobs_charge_commission_only.sql
create trigger t after update on public.orders for each row execute function public.fn_auto_credit_technician();

\set tech '00000000-0000-0000-0000-000000000002'
insert into public.orders (label, technician_id, accepted_offer_amount, estimated_price) values
  ('cash', :'tech', 250, 350), ('unpaid', :'tech', 100, 100), ('online', :'tech', 100, 100),
  ('deposit', :'tech', 100, 100), ('self_recorded', :'tech', 100, 100), ('failed', :'tech', 100, 100),
  ('no_tech', null, 100, 100);
insert into public.payments
  select o.id, p.provider, p.amount, p.status, p.metadata from (values
    ('cash', 'cod', 300, 'succeeded', jsonb_build_object('recorded_by', :'tech')),
    ('online', 'card', 130, 'succeeded', null),
    ('deposit', 'card', 50, 'succeeded', '{}'),
    ('deposit', 'cash', 50, 'succeeded', jsonb_build_object('recorded_by', :'tech')),
    ('self_recorded', 'bank', 100, 'succeeded', jsonb_build_object('recorded_by', :'tech')),
    ('failed', 'card', 100, 'failed', null)
  ) p(label, provider, amount, status, metadata) join public.orders o using (label);
update public.orders set status = 'completed';
-- Reopening and completing again must not charge twice.
update public.orders set status = 'repairing';
update public.orders set status = 'completed';

do $$
declare r record;
begin
  for r in
    select x.label, x.expected, coalesce(sum(e.amount), 0) actual
    from (values ('cash', -50), ('unpaid', -20), ('online', 80), ('deposit', 30),
                 ('self_recorded', -20), ('failed', -20), ('no_tech', 0)) x(label, expected)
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
