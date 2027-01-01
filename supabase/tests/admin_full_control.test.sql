-- Local test for 20270101100000_admin_full_control.sql. Run with supabase/tests/run.sh.
\set ON_ERROR_STOP on
set client_min_messages = warning;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if;
  end loop;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth to authenticated;
create table public.users (id uuid primary key, name text, phone text, role text, is_admin boolean default false,
  account_status text default 'active', deleted_at timestamptz, push_token text);
create table public.technicians (user_id uuid, verification_status text default 'approved', technician_status text default 'active', deleted_at timestamptz);
create table public.couriers (user_id uuid, verification_status text default 'approved', courier_status text default 'active');
create table public.orders (id uuid primary key, order_number text, user_id uuid, technician_id uuid, status text default 'pending', device_brand text, device_model text,
  estimated_price numeric, accepted_offer_amount numeric, final_price numeric, delivery_fee numeric, discount_code text, discount_amount numeric,
  spare_parts_cost numeric not null default 0, payment_method text default 'cod', payment_status text default 'unpaid', payment_mode text, upfront_amount_due numeric,
  amount_paid numeric not null default 0, address text, latitude numeric, longitude numeric, customer_phone text, technician_phone text, scheduled_date timestamptz,
  estimated_repair text, rejection_reason text, fulfillment_type text, service_type text, updated_at timestamptz);
create table public.order_offers (order_id uuid, technician_id uuid, status text, decided_at timestamptz, updated_at timestamptz);
create table public.order_timeline (id uuid default gen_random_uuid(), order_id uuid, status text, note text, created_at timestamptz default clock_timestamp());
create table public.payments (order_id uuid, provider text, amount numeric, status text, metadata jsonb);
create table public.messages (order_id uuid, content text);
create table public.loyalty_transactions (user_id uuid, type text, points int, reason text);
create table public.payment_methods (code text);
create table public.delivery_tasks (id uuid primary key default gen_random_uuid(), order_id uuid, task_type text, status text, courier_id uuid, courier_contact_phone text,
  pickup_address text, pickup_latitude float8, pickup_longitude float8, pickup_contact_name text, pickup_contact_phone text,
  dropoff_address text, dropoff_latitude float8, dropoff_longitude float8, dropoff_contact_name text, dropoff_contact_phone text,
  accepted_at timestamptz, picked_up_at timestamptz, delivered_at timestamptz, completed_at timestamptz, pickup_confirmed_at timestamptz,
  delivery_confirmed_at timestamptz, unique (order_id, task_type));
create table public.technician_withdrawals (id uuid primary key, technician_id uuid, amount numeric, status text default 'pending', notes text, updated_at timestamptz);
create table public.technician_wallet_entries (technician_id uuid, amount numeric, kind text, description text);
create table public.broadcasts (audience text);
create table public.scheduled_notifications (audience text);
create table public.request_faqs (id uuid, q_ar text, a_ar text, enabled boolean);
create table public.request_device_types (id uuid, name_ar text, enabled boolean, sort_order int);
create table public.admin_audit_log (actor_id uuid, action text, target_type text, target_id text, details jsonb);
create table public.notifications (user_id uuid, title text, body text);
create function public.is_admin(uid uuid) returns boolean language sql stable security definer as
  $$ select coalesce((select is_admin from public.users where id = uid), false) $$;
create function public.log_admin_change() returns trigger language plpgsql security definer as
  $$ begin insert into public.admin_audit_log (actor_id, target_type) values (auth.uid(), tg_table_name); return null; end $$;
create function public.create_notification(a uuid, b text, c text, d text, e text, f text, g uuid) returns void language sql security definer as
  $$ insert into public.notifications select a, b, d where a is not null $$;
create function public.is_approved_technician(uid uuid) returns boolean language sql stable as
  $$ select exists (select 1 from public.technicians where user_id = uid and verification_status = 'approved') $$;
create function public._phone_on_file(uid uuid) returns text language sql stable as $$ select phone from public.users where id = uid $$;
create function public._is_cash_order(o public.orders) returns boolean language sql as $$ select coalesce(o.payment_method, 'cod') in ('cod', 'cash') $$;
create function public._capped_discount(text, d numeric, p numeric) returns numeric language sql as $$ select least(coalesce(d, 0), p) $$;
create function public._min_delivery_fee(o public.orders) returns numeric language sql as $$ select 10.0 $$;
create function public.order_customer_total(o public.orders) returns numeric language sql stable as $$
  select greatest(0, coalesce(o.accepted_offer_amount, o.final_price, o.estimated_price, 0) + coalesce(o.delivery_fee, 0) - coalesce(o.discount_amount, 0)) $$;
create function public.payment_upfront_due(t numeric) returns table (mode text, due numeric) language sql as $$ select 'full_upfront', t $$;
-- The same audience test as the live function.
create function public.process_due_scheduled_notifications() returns void language plpgsql as $function$
declare r record;
begin
  for r in select * from public.scheduled_notifications loop
    insert into public.notifications select u.id, 'scheduled', r.audience from public.users u
    where (
      r.audience = 'all'
      or (r.audience = 'customers' and (u.role = 'customer' or u.role is null))
      or (r.audience = 'technicians' and u.role = 'technician')
    );
  end loop;
end $function$;
create function public.log_order_status() returns trigger language plpgsql as
  $$ begin insert into public.order_timeline (order_id, status) values (new.id, new.status); return null; end $$;
create trigger a_log after update of status on public.orders for each row when (new.status is distinct from old.status) execute function public.log_order_status();

\ir ../migrations/20270101100000_admin_full_control.sql
\ir ../migrations/20270101100000_admin_full_control.sql
create trigger b_notify after update on public.orders for each row execute function public.notify_order_changes();
grant usage on schema public to authenticated, anon;

-- 1 admin, 2 customer, 3 and 4 technicians, 5 and 6 couriers
create function u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
insert into public.users (id, name, phone, role, is_admin) select u(n), 'u' || n, '05' || n, case n when 5 then 'courier' else 'customer' end, n = 1 from generate_series(1, 6) n;
insert into public.technicians (user_id) values (u(3)), (u(4));
insert into public.couriers (user_id) values (u(5)), (u(6));
insert into public.payment_methods values ('cod'), ('card');
insert into public.orders (id, user_id, estimated_price, fulfillment_type, address) select u(100 + n), u(2), 100, 'pickup', 'a' from generate_series(1, 6) n;
insert into public.order_offers (order_id, technician_id, status) values (u(101), u(3), 'pending'), (u(101), u(4), 'pending');

create function expect_error(q text, e text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm not like '%' || e || '%' then raise exception 'FAIL: % gave "%", wanted "%"', q, sqlerrm, e; end if;
    return;
  end;
  raise exception 'FAIL: % went through', q;
end $$;

-- Strangers, and signed-in people who are not admins.
set role anon;
select expect_error('select public.admin_adjust_points(u(2), 5, ''x'')', 'permission denied');
reset role;
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000003';
select expect_error(q, 'admin only') from unnest(array[
  'select public.admin_set_order_status(u(101), ''completed'')', 'select public.admin_assign_technician(u(101), u(3), 5)',
  'select public.admin_update_order(u(101), ''{}'')', 'select public.admin_mark_order_refunded(u(101))',
  'select public.admin_create_delivery_task(u(101), ''pickup'')', 'select public.admin_manage_delivery_task(u(1), ''cancel'')',
  'select public.admin_decide_withdrawal(u(1), ''paid'')', 'select public.admin_adjust_technician_wallet(u(3), 50, ''x'')',
  'select public.admin_adjust_points(u(3), 50, ''x'')', 'select public.admin_notify_user(u(2), ''a'', ''b'')']) q;
select expect_error('select * from public.audience_user_ids(''all'')', 'permission denied');
select expect_error('insert into public.order_admin_notes (order_id, body) values (u(101), ''x'')', 'row-level security');

set test.uid = '00000000-0000-0000-0000-000000000001';
insert into public.order_admin_notes (order_id, body) values (u(101), 'call him');
select expect_error('insert into public.order_admin_notes (order_id, author_id, body) values (u(101), u(2), ''x'')', 'row-level security');

-- Assigning, moving and pricing.
select expect_error('select public.admin_set_order_status(u(101), ''repairing'')', 'technician_required');
select expect_error('select public.admin_assign_technician(u(101), u(2), 100)', 'not_eligible_technician');
select expect_error('select public.admin_assign_technician(u(101), u(3))', 'invalid_amount');
select public.admin_assign_technician(u(101), u(3), 200) \g /dev/null
select public.admin_update_order(u(101), '{"price": 250, "discount_amount": 20, "address": "b"}') \g /dev/null
select expect_error('select public.admin_update_order(u(101), ''{"status": "completed"}'')', 'invalid_field');
select expect_error('select public.admin_update_order(u(101), ''{"price": -1}'')', 'invalid_amount');
select expect_error('select public.admin_update_order(u(101), ''{"discount_amount": 900}'')', 'invalid_discount_amount');
select expect_error('select public.admin_update_order(u(101), ''{"payment_method": "gold"}'')', 'invalid_field');
reset role;
do $$ declare o public.orders; begin
  select * into o from public.orders where id = u(101);
  assert o.status = 'accepted' and o.technician_id = u(3) and public.order_customer_total(o) = 240 and o.upfront_amount_due = 240, 'assigned and priced';
  assert (select array_agg(status order by technician_id) from public.order_offers) = array['accepted', 'expired'], 'offers closed';
  assert (select pickup_address || dropoff_contact_name || status from public.delivery_tasks) = 'bu3available', 'pickup leg opened and kept in step';
end $$;
insert into public.payments values (u(101), 'cod', 100, 'succeeded', jsonb_build_object('recorded_by', u(1)));
update public.orders set amount_paid = 100 where id = u(101);
set role authenticated;
select expect_error('select public.admin_assign_technician(u(101), u(4))', 'technician_holds_cash');
select expect_error('select public.admin_update_order(u(101), ''{"price": 50}'')', 'total_below_paid');
select expect_error('select public.admin_update_order(u(101), ''{"payment_method": "card"}'')', 'locked');

-- Deliveries.
reset role;
create temp table task as select id from public.delivery_tasks;
grant select on task to authenticated;
set role authenticated;
select expect_error('select public.admin_manage_delivery_task((select id from task), ''assign'', u(2))', 'not_eligible_courier');
select public.admin_manage_delivery_task(id, 'assign', u(5)) from task \g /dev/null
select public.admin_manage_delivery_task(id, 'assign', u(6)) from task \g /dev/null
select expect_error('select public.admin_create_delivery_task(u(101), ''pickup'')', 'task_already_exists');

-- Cancelling needs a reason, frees the courier and allows a refund.
select expect_error('select public.admin_set_order_status(u(101), ''cancelled'', '' '')', 'reason_required');
select expect_error('select public.admin_mark_order_refunded(u(101))', 'nothing_to_refund');
select public.admin_set_order_status(u(101), 'cancelled', 'no parts') \g /dev/null
select expect_error('select public.admin_set_order_status(u(101), ''repairing'')', 'order_is_closed');
select expect_error('select public.admin_update_order(u(101), ''{"price": 300}'')', 'order_is_closed');
select public.admin_mark_order_refunded(u(101)) \g /dev/null
reset role;
do $$ begin
  assert (select status from public.delivery_tasks) = 'cancelled', 'leg cancelled';
  assert (select note from public.order_timeline where status = 'cancelled') = 'no parts', 'reason kept';
  assert (select payment_status || amount_paid from public.orders where id = u(101)) = 'refunded0', 'refunded';
  assert (select status from public.payments) = 'refunded', 'payment refunded';
  assert exists (select 1 from public.notifications where user_id = u(5)) and exists (select 1 from public.notifications where user_id = u(6) and title like 'أُلغيت%'), 'couriers told';
end $$;
set role authenticated;
-- A cancelled order comes back with another technician, and its leg reopens.
select public.admin_assign_technician(u(101), u(4)) \g /dev/null
select expect_error('select public.admin_set_order_status(u(102), ''completed'')', 'technician_required');
select public.admin_assign_technician(u(102), u(3), 100) \g /dev/null
select public.admin_update_order(u(102), '{"payment_method": "card"}') \g /dev/null
select expect_error('select public.admin_set_order_status(u(102), ''completed'')', 'payment_required');
select public.admin_update_order(u(102), '{"payment_method": "cod"}') \g /dev/null
select public.admin_set_order_status(u(102), 'completed') \g /dev/null
select public.admin_update_order(u(102), '{"spare_parts_cost": 30}') \g /dev/null
select expect_error('select public.admin_assign_technician(u(102), u(4))', 'order_is_closed');

-- Points, wallet and withdrawals.
select expect_error('select public.admin_adjust_points(u(2), -5, ''x'')', 'insufficient_balance');
select expect_error('select public.admin_adjust_points(u(2), 5, '''')', 'reason_required');
select public.admin_adjust_points(u(2), 50, 'gift'), public.admin_adjust_points(u(2), -20, 'fix') \g /dev/null
select expect_error('select public.admin_adjust_technician_wallet(u(2), 5, ''x'')', 'not_eligible_technician');
select public.admin_adjust_technician_wallet(u(3), 100, 'bonus') \g /dev/null
reset role;
insert into public.technician_withdrawals (id, technician_id, amount) values (u(201), u(3), 80), (u(202), u(3), 859.20);
set role authenticated;
select expect_error('select public.admin_decide_withdrawal(u(202), ''approved'')', 'insufficient_balance');
select expect_error('select public.admin_decide_withdrawal(u(202), ''rejected'')', 'reason_required');
select public.admin_decide_withdrawal(u(201), 'approved') \g /dev/null
select public.admin_decide_withdrawal(u(201), 'paid') \g /dev/null
select expect_error('select public.admin_decide_withdrawal(u(201), ''paid'')', 'invalid_transition');
select public.admin_decide_withdrawal(u(202), 'rejected', 'wrong amount') \g /dev/null
select public.admin_notify_user(u(2), 'hello', 'body') \g /dev/null
reset role;
do $$ begin
  assert (select delivery.status from public.delivery_tasks delivery where order_id = u(101)) = 'available', 'leg reopened';
  assert (select status || payment_status from public.orders where id = u(101)) = 'acceptedunpaid', 'order reopened';
  assert (select sum(case type when 'earn' then points else -points end) from public.loyalty_transactions) = 30, 'points';
  assert (select sum(amount) from public.technician_wallet_entries where technician_id = u(3)) = 20, 'wallet';
  assert (select count(*) from public.admin_audit_log where target_type = 'orders') > 5, 'orders are logged';
end $$;

-- Audiences go by record, not by the last portal; blocked accounts get nothing.
update public.users set account_status = 'blocked' where id = u(6);
do $$ begin
  assert (select array_agg(id order by id) from public.audience_user_ids('technicians')) = array[u(3), u(4)], 'technicians';
  assert (select array_agg(id) from public.audience_user_ids('couriers')) = array[u(5)], 'couriers';
  assert (select count(*) from public.audience_user_ids('customers')) = 4, 'customers';
  assert (select count(*) from public.audience_user_ids('nonsense')) = 0, 'unknown';
end $$;
insert into public.scheduled_notifications values ('couriers');
select public.process_due_scheduled_notifications() \g /dev/null
do $$ begin
  assert (select array_agg(user_id) from public.notifications where title = 'scheduled') = array[u(5)], 'scheduled to couriers';
end $$;
update public.orders set status = 'expired' where id = u(103);
do $$ begin
  assert exists (select 1 from public.notifications where body = 'حالة طلبك الآن: انتهت مدة استقبال العروض'), 'expired in Arabic';
end $$;

-- The rollback runs, and the migration can go on again.
\ir ../rollback/20270101100000_admin_full_control.sql
do $$ begin
  assert to_regprocedure('public.admin_adjust_points(uuid, integer, text)') is null, 'functions dropped';
  assert pg_get_functiondef('public.process_due_scheduled_notifications()'::regprocedure) not like '%audience_user_ids%', 'sender restored';
end $$;
\ir ../migrations/20270101100000_admin_full_control.sql
\echo 'admin_full_control: all checks passed'
