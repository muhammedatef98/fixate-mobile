-- Local test for 20270101025653_marketplace_abuse_hardening.sql.
-- Run with supabase/tests/run.sh (throwaway Postgres, never the live project).
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;

-- ── Minimal copy of the production objects the migration touches ───────────
do $$ begin
  create role anon; create role authenticated; create role service_role;
exception when duplicate_object then null; end $$;
create schema auth; create schema extensions;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table auth.users (id uuid primary key, phone text);
create table public.users (id uuid primary key, name text, phone text, role text, is_admin boolean default false,
  account_status text default 'active', push_token text);
create table public.user_public_cards (id uuid primary key, name text, avatar_url text);
create table public.orders (id uuid primary key default gen_random_uuid(), user_id uuid, technician_id uuid,
  status text default 'pending', service_type text, fulfillment_type text, estimated_price numeric, final_price numeric,
  accepted_offer_amount numeric, discount_code text, discount_amount numeric default 0, delivery_fee numeric,
  delivery_area text, accessories jsonb default '[]', protection_addons jsonb default '[]', customer_phone text,
  technician_phone text, payment_mode text, upfront_amount_due numeric, address text, latitude numeric,
  longitude numeric, updated_at timestamptz);
create table public.order_offers (id uuid primary key default gen_random_uuid(), order_id uuid, technician_id uuid,
  amount numeric, status text default 'pending', decided_at timestamptz, updated_at timestamptz);
create table public.delivery_tasks (id uuid primary key default gen_random_uuid(), order_id uuid, task_type text,
  status text, courier_id uuid, pickup_address text, pickup_latitude float8, pickup_longitude float8,
  pickup_contact_name text, pickup_contact_phone text, dropoff_contact_name text, dropoff_contact_phone text,
  notes text, unique (order_id, task_type));
create table public.technicians (id uuid primary key default gen_random_uuid(), user_id uuid, full_name text,
  phone text, specialization text[], rating numeric default 0, total_jobs int default 0, available boolean default true,
  city text, bio text, national_id text, id_document_url text, verification_status text default 'approved',
  technician_status text default 'active', deleted_at timestamptz);
create table public.couriers (id uuid primary key default gen_random_uuid(), user_id uuid, city text, id_number text,
  verification_status text default 'approved');
create table public.reviews (id uuid primary key default gen_random_uuid(), technician_id uuid, rating int, deleted_at timestamptz);
create table public.community_posts (id uuid primary key default gen_random_uuid(), technician_id uuid, content text,
  image_url text, tag text, likes_count int default 0, comments_count int default 0, report_count int default 0,
  created_at timestamptz default now());
create table public.community_comments (id uuid primary key default gen_random_uuid(), technician_id uuid,
  content text, likes_count int default 0, created_at timestamptz default now());
create table public.market_comments (id uuid primary key default gen_random_uuid(), user_id uuid, content text,
  author_name text, created_at timestamptz default now());
create table public.messages (id int); create table public.courier_chat_messages (id int);
create table public.market_listings (id int); create table public.market_threads (id int);
create table public.market_messages (id int); create table public.technician_withdrawals (id int);
create table public.discount_codes (code text, discount_type text, discount_value numeric, max_discount numeric);
create table public.pricing_addons (kind text, device_type text, item_key text, name_ar text, name_en text,
  price numeric, active boolean default true);
create table public.service_area_cities (id uuid primary key, name_en text, enabled boolean, delivery_fee numeric);
create table public.service_area_neighborhoods (city_id uuid, enabled boolean default true, delivery_fee numeric);
create table public.platform_settings (key text primary key, value jsonb);
create table public.admin_roles (id uuid primary key default gen_random_uuid(), key text, is_system boolean default false);
create table public.admin_role_permissions (role_id uuid references public.admin_roles on delete cascade, permission_key text);
create table public.admin_staff (id uuid primary key default gen_random_uuid(), user_id uuid, role_id uuid, is_active boolean default true);
create table public.admin_staff_permission_overrides (staff_id uuid, permission_key text, effect text);
create table public.admin_audit_log (actor_id uuid, action text);

create function public.is_admin(uid uuid) returns boolean language sql stable security definer as
  $$ select coalesce((select is_admin from public.users where id = uid), false) $$;
create function public.is_direct_api_write() returns boolean language sql stable as
  $$ select current_user in ('authenticated', 'anon') $$;
create function public.is_approved_technician(uid uuid) returns boolean language sql stable security definer as
  $$ select exists (select 1 from public.technicians where user_id = uid and verification_status = 'approved') $$;
create function public.is_technician(uid uuid) returns boolean language sql stable security definer as $$ select true $$;
create function public.cleanup_expired_otps() returns void language sql as $$ $$;
create function public.payment_upfront_due(t numeric, out mode text, out due numeric) returns setof record
  language sql as $$ select 'full_upfront', t $$;
create function public.order_customer_total(o public.orders) returns numeric language sql stable as $$
  select greatest(0, round(coalesce(o.accepted_offer_amount, o.final_price, o.estimated_price, 0) + coalesce(o.delivery_fee, 0)
    + coalesce((select sum((a->>'price')::numeric) from jsonb_array_elements(o.accessories) a), 0)
    + coalesce((select sum((a->>'price')::numeric) from jsonb_array_elements(o.protection_addons) a), 0)
    - coalesce(o.discount_amount, 0), 2)) $$;
create function public.orders_fill_technician_phone() returns trigger language plpgsql as $$ begin return new; end $$;
create trigger orders_fill_technician_phone_trg before update on public.orders for each row
  when (new.technician_id is distinct from old.technician_id) execute function public.orders_fill_technician_phone();

-- The policies under test; the rest only need to let rows through.
alter table public.users enable row level security;
alter table public.discount_codes enable row level security;
create policy discount_codes_read_active on public.discount_codes for select using (true);
alter table public.admin_audit_log enable row level security;
create policy "staff_mgmt insert audit" on public.admin_audit_log for insert with check (true);
grant usage on schema public, auth to anon, authenticated;
grant all on all tables in schema public to anon, authenticated;

\ir ../migrations/20270101025653_marketplace_abuse_hardening.sql
-- The migration must be safe to run twice.
\ir ../migrations/20270101025653_marketplace_abuse_hardening.sql
\ir ../migrations/20270101030003_lock_marketplace_trigger_functions.sql

-- ── Fixtures: 1 customer, 2 technician, 3 suspended, 4 staff manager, 5 admin, 6 other technician
create function pg_temp.u(n int) returns uuid language sql immutable as
  $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
insert into public.users (id, name, phone, is_admin, account_status)
  select pg_temp.u(n), 'user' || n, '+96650000000' || n, n = 5, case when n = 3 then 'suspended' else 'active' end
  from generate_series(1, 6) n;
insert into public.user_public_cards select id, name from public.users;
insert into public.technicians (user_id, full_name, national_id, rating) values
  (pg_temp.u(2), 'Tech', '1000000000', 0), (pg_temp.u(6), 'Other', '1000000001', 5);
insert into public.couriers (user_id, id_number) values (pg_temp.u(6), '1');
insert into public.service_area_cities values
  (pg_temp.u(81), 'Qatif', true, 50), (pg_temp.u(82), 'Saihat', true, 50), (pg_temp.u(83), 'Abha', false, 5);
insert into public.service_area_neighborhoods values
  (pg_temp.u(81), true, 20), (pg_temp.u(81), true, 0), (pg_temp.u(83), true, 1);
insert into public.platform_settings values ('free_delivery_enabled', 'false'), ('free_delivery_promo_code', '""');
insert into public.pricing_addons values
  ('accessory', null, 'case', 'جراب', 'Case', 40), ('accessory', 'laptop', 'case', 'حقيبة', 'Sleeve', 90),
  ('protection', null, 'glass', 'لاصقة', 'Glass', 30);
insert into public.discount_codes values ('HALF', 'percent', 50, null), ('TEN', 'fixed', 10, null), ('CAP', 'percent', 50, 20);

create function pg_temp.act(n int, stmt text) returns bigint language plpgsql as $$
declare c bigint; begin
  perform set_config('test.uid', pg_temp.u(n)::text, true);
  execute 'set local role authenticated';
  execute stmt; get diagnostics c = row_count;
  execute 'reset role';
  return c;
end $$;
create function pg_temp.denied(label text, n int, stmt text) returns void language plpgsql as $$
declare c bigint; begin
  begin c := pg_temp.act(n, stmt);
  exception when insufficient_privilege or invalid_parameter_value then return; end;
  if c > 0 then raise exception 'FAIL (was allowed): %', label; end if;
end $$;
create function pg_temp.allowed(label text, n int, stmt text) returns void language plpgsql as $$
begin
  if pg_temp.act(n, stmt) = 0 then raise exception 'FAIL (was blocked): %', label; end if;
end $$;
create function pg_temp.eq(label text, got anyelement, want anyelement) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL %: got %, want %', label, got, want; end if;
end $$;
-- Customer 1 orders, technician 2 offers, customer accepts. Returns the order.
create function pg_temp.deal(cols text, vals text, offer numeric) returns public.orders language plpgsql as $$
declare v_id uuid := gen_random_uuid(); v_offer uuid; o public.orders; begin
  perform pg_temp.act(1, format('insert into public.orders (id, user_id, customer_phone, %s) values (%L, %L, ''+966500000001'', %s)',
    cols, v_id, pg_temp.u(1), vals));
  insert into public.order_offers (order_id, technician_id, amount) values (v_id, pg_temp.u(2), offer) returning id into v_offer;
  perform pg_temp.act(1, format('select public.accept_order_offer(%L)', v_offer));
  select * into o from public.orders where id = v_id;
  return o;
end $$;

-- ── Prices ─────────────────────────────────────────────────────────────────
do $$ declare o public.orders; begin
  o := pg_temp.deal('estimated_price, discount_code, discount_amount, delivery_fee, delivery_area',
    '10000, ''half'', 10000, 50, ''Saihat''', 200);
  perform pg_temp.eq('percent code is worth its percentage of the offer', o.discount_amount, 100::numeric);
  perform pg_temp.eq('amount due follows', o.upfront_amount_due, 150::numeric);
  o := pg_temp.deal('discount_code, discount_amount, delivery_fee', '''CAP'', 20, 50', 200);
  perform pg_temp.eq('max discount kept', o.discount_amount, 20::numeric);
  o := pg_temp.deal('discount_code, discount_amount, delivery_fee', '''TEN'', 10, 50', 200);
  perform pg_temp.eq('fixed code kept', o.discount_amount, 10::numeric);
  o := pg_temp.deal('delivery_fee', '50', 200);
  perform pg_temp.eq('no code, no discount', o.discount_amount, 0::numeric);

  o := pg_temp.deal('delivery_area', '''Saihat''', 200);
  perform pg_temp.eq('missing delivery fee is charged', o.delivery_fee, 50::numeric);
  o := pg_temp.deal('delivery_fee, delivery_area', '20, ''Qatif''', 200);
  perform pg_temp.eq('honest neighborhood fee untouched', o.delivery_fee, 20::numeric);
  o := pg_temp.deal('delivery_fee, delivery_area', '0, ''Abha''', 200);
  perform pg_temp.eq('uncovered city cannot dodge the fee', o.delivery_fee, 10::numeric);
  o := pg_temp.deal('delivery_fee, fulfillment_type', '0, ''personal_handoff''', 200);
  perform pg_temp.eq('hand-off has no delivery fee', o.delivery_fee, 0::numeric);
  update public.platform_settings set value = 'true' where key = 'free_delivery_enabled';
  o := pg_temp.deal('delivery_fee', '0', 200);
  perform pg_temp.eq('free delivery respected', o.delivery_fee, 0::numeric);
  update public.platform_settings set value = 'false' where key = 'free_delivery_enabled';

  o := pg_temp.deal('delivery_fee, accessories, protection_addons',
    '50, ''[{"id":"case","price":0,"name_en":"x"}]'', ''[{"id":"glass","price":1}]''', 200);
  perform pg_temp.eq('add-ons use catalog prices', o.upfront_amount_due, 320::numeric);
  perform pg_temp.eq('add-on name from catalog', o.accessories -> 0 ->> 'name_en', 'Case');
  o := pg_temp.deal('delivery_fee, accessories', '50, ''[{"id":"case","price":90}]''', 200);
  perform pg_temp.eq('device-specific price kept', o.upfront_amount_due, 340::numeric);
end $$;
select pg_temp.denied('made-up add-on', 1, format(
  'insert into public.orders (user_id, accessories) values (%L, ''[{"id":"nope","price":1}]'')', pg_temp.u(1)));

-- ── Customer contact ───────────────────────────────────────────────────────
do $$ declare o public.orders; v_id uuid := gen_random_uuid(); begin
  perform pg_temp.act(1, format('insert into public.orders (id, user_id, customer_phone) values (%L, %L, ''+966500000001'')', v_id, pg_temp.u(1)));
  perform pg_temp.eq('phone hidden while open', (select customer_phone from public.orders where id = v_id), null::text);
  perform pg_temp.denied('technician reads open-order customer', 6,
    format('select 1 from public.users where id = %L', pg_temp.u(1)));
  o := pg_temp.deal('fulfillment_type, delivery_fee', '''pickup'', 50', 100);
  perform pg_temp.eq('phone filled on acceptance', o.customer_phone, '+966500000001');
  perform pg_temp.eq('courier gets the phone', (select pickup_contact_phone from public.delivery_tasks where order_id = o.id), '+966500000001');
  perform pg_temp.allowed('assigned technician reads customer', 2,
    format('select 1 from public.users where id = %L', pg_temp.u(1)));
  perform pg_temp.allowed('own profile', 1, format('select 1 from public.users where id = %L', pg_temp.u(1)));
  -- Nobody has a number on file: keep what the customer typed.
  update public.users set phone = null where id = pg_temp.u(4);
  perform pg_temp.act(4, format('insert into public.orders (user_id, customer_phone) values (%L, ''0555'')', pg_temp.u(4)));
  perform pg_temp.eq('typed phone kept', (select customer_phone from public.orders where user_id = pg_temp.u(4)), '0555');
end $$;

-- ── Suspended accounts ─────────────────────────────────────────────────────
select pg_temp.denied('suspended orders', 3, format('insert into public.orders (user_id) values (%L)', pg_temp.u(3)));
select pg_temp.denied('suspended comments', 3, format('insert into public.market_comments (user_id) values (%L)', pg_temp.u(3)));
select pg_temp.denied('suspended takes a delivery', 3, format('update public.delivery_tasks set courier_id = %L', pg_temp.u(3)));
select pg_temp.allowed('active takes a delivery', 6, format('update public.delivery_tasks set courier_id = %L', pg_temp.u(6)));

-- ── Community, comments ────────────────────────────────────────────────────
do $$ begin
  perform pg_temp.act(2, format('insert into public.community_posts (technician_id, content, likes_count, report_count) values (%L, ''a'', 99, -5)', pg_temp.u(2)));
  perform pg_temp.eq('likes start at zero', (select likes_count + report_count from public.community_posts), 0);
  perform pg_temp.act(2, format('insert into public.community_comments (technician_id, content, likes_count) values (%L, ''a'', 99)', pg_temp.u(2)));
  perform pg_temp.eq('comment likes start at zero', (select likes_count from public.community_comments), 0);
  perform pg_temp.denied('reset reports', 2, 'update public.community_posts set report_count = -9');
  perform pg_temp.denied('comment likes', 2, 'update public.community_comments set likes_count = 9');
  perform pg_temp.allowed('edit own text', 2, 'update public.community_posts set content = ''b''');
  update public.community_posts set likes_count = 1;  -- the counter trigger's path
  perform pg_temp.act(1, format('insert into public.market_comments (user_id, content, author_name) values (%L, ''x'', ''Fixate'')', pg_temp.u(1)));
  perform pg_temp.eq('comment author from profile', (select author_name from public.market_comments), 'user1');
  update public.technicians set technician_status = 'suspended' where user_id = pg_temp.u(6);
  perform pg_temp.eq('suspended technician leaves community', public.is_technician(pg_temp.u(6)), false);
  update public.technicians set technician_status = 'active' where user_id = pg_temp.u(6);
end $$;

-- ── Verified identity ──────────────────────────────────────────────────────
select pg_temp.denied('swap verified id', 2, format('update public.technicians set national_id = ''2'' where user_id = %L', pg_temp.u(2)));
select pg_temp.denied('swap courier id', 6, 'update public.couriers set id_number = ''2''');
select pg_temp.allowed('edit bio', 2, format('update public.technicians set bio = ''hi'' where user_id = %L', pg_temp.u(2)));
select pg_temp.allowed('resubmit', 2, format(
  'update public.technicians set national_id = ''2'', verification_status = ''submitted'' where user_id = %L', pg_temp.u(2)));
update public.technicians set verification_status = 'approved';

-- ── Staff roles (4 manages staff, 5 is a full admin) ───────────────────────
insert into public.admin_roles (id, key, is_system) values
  (pg_temp.u(91), 'super_admin', true), (pg_temp.u(92), 'support', true), (pg_temp.u(93), 'hr', false);
insert into public.admin_role_permissions values (pg_temp.u(91), 'full_admin_access'), (pg_temp.u(92), 'support_management'), (pg_temp.u(93), 'staff_management');
insert into public.admin_staff (id, user_id, role_id) values (pg_temp.u(94), pg_temp.u(4), pg_temp.u(93)), (pg_temp.u(95), pg_temp.u(5), pg_temp.u(91));
select pg_temp.denied('self-promotion', 4, format('update public.admin_staff set role_id = %L where id = %L', pg_temp.u(91), pg_temp.u(94)));
select pg_temp.denied('friend as super admin', 4, format('insert into public.admin_staff (user_id, role_id) values (%L, %L)', pg_temp.u(1), pg_temp.u(91)));
select pg_temp.denied('grant override', 4, format('insert into public.admin_staff_permission_overrides values (%L, ''full_admin_access'', ''grant'')', pg_temp.u(94)));
select pg_temp.denied('own override', 4, format('insert into public.admin_staff_permission_overrides values (%L, ''finance'', ''grant'')', pg_temp.u(94)));
select pg_temp.denied('widen a role', 4, format('insert into public.admin_role_permissions values (%L, ''full_admin_access'')', pg_temp.u(92)));
select pg_temp.denied('remove the super admin', 4, format('delete from public.admin_staff where id = %L', pg_temp.u(95)));
select pg_temp.denied('forge audit row', 4, format('insert into public.admin_audit_log values (%L, ''x'')', pg_temp.u(5)));
select pg_temp.allowed('hire support', 4, format('insert into public.admin_staff (user_id, role_id) values (%L, %L)', pg_temp.u(1), pg_temp.u(92)));
select pg_temp.allowed('full admin promotes', 5, format('insert into public.admin_staff (user_id, role_id) values (%L, %L)', pg_temp.u(6), pg_temp.u(91)));

-- ── Technician cards ───────────────────────────────────────────────────────
insert into public.reviews (technician_id, rating, deleted_at) values
  (pg_temp.u(2), 5, null), (pg_temp.u(2), 4, null), (pg_temp.u(2), 1, now());
insert into public.orders (user_id, technician_id, status) values (pg_temp.u(1), pg_temp.u(2), 'completed');
do $$ declare c record; begin
  select * into c from public.get_technician_cards() limit 1;
  perform pg_temp.eq('best rated first', c.user_id, pg_temp.u(2));
  perform pg_temp.eq('real rating', c.rating, 4.5);
  perform pg_temp.eq('real jobs', c.total_jobs, 1);
end $$;

-- ── Privileges ─────────────────────────────────────────────────────────────
do $$ begin
  perform pg_temp.denied('mint a push ticket', 1, 'insert into public.push_dispatch_tickets default values');
  perform pg_temp.denied('truncate', 1, 'truncate public.market_comments');
  perform pg_temp.allowed('signed-in customer finds a code', 1, 'select 1 from public.discount_codes');
  set local role anon;
  perform pg_temp.eq('codes hidden from the public key', (select count(*) from public.discount_codes), 0::bigint);
  reset role;
end $$;
select 'marketplace_abuse: OK' as result;
