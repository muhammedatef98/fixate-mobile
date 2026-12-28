-- Local test for 20261228122241_content_authorization_hardening.sql.
-- Run with supabase/tests/run.sh (throwaway Postgres, never the live project).
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;

-- ── Minimal copy of the production objects the migration touches ───────────
do $$ begin
  create role anon; create role authenticated; create role service_role;
exception when duplicate_object then null; end $$;
create schema auth; create schema storage;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.users (id uuid primary key, is_admin boolean default false, staff text);
create table public.orders (id uuid primary key, user_id uuid, technician_id uuid, status text,
  discount_code text, discount_amount numeric);
create table public.delivery_tasks (id uuid primary key, order_id uuid, courier_id uuid);
create table public.market_listings (id uuid primary key default gen_random_uuid(), seller_id uuid,
  title text, status text default 'pending', is_official boolean default false, moderation_reason text,
  admin_notes text, archived_at timestamptz, created_at timestamptz default now());
create table public.market_threads (id uuid primary key default gen_random_uuid(), listing_id uuid,
  buyer_id uuid, seller_id uuid, unread_for_buyer boolean default false, unread_for_seller boolean default false,
  last_read_at_buyer timestamptz, last_read_at_seller timestamptz, archived_for_buyer boolean default false,
  archived_for_seller boolean default false, last_message_preview text);
create table public.messages (id uuid primary key default gen_random_uuid(), order_id uuid, sender_id uuid,
  content text, is_read boolean default false);
create table public.courier_chat_messages (id uuid primary key default gen_random_uuid(), task_id uuid,
  sender_id uuid, content text, is_read boolean default false);
create table public.support_threads (id uuid primary key default gen_random_uuid(), user_id uuid, subject text,
  status text default 'open', closed_at timestamptz, closed_reason text, assigned_admin_id uuid,
  assigned_at timestamptz, last_admin_id uuid, auto_reply_sent boolean default false, internal_note text,
  warned_at timestamptz, unread_for_user boolean default false, unread_for_admin boolean default false);
create table public.support_messages (id uuid primary key default gen_random_uuid(), thread_id uuid,
  sender_id uuid, is_admin boolean default false, is_system boolean default false, content text,
  created_at timestamptz default now());
create table public.reviews (id uuid primary key default gen_random_uuid(), order_id uuid, user_id uuid,
  technician_id uuid, rating int, comment text, created_at timestamptz default now(), deleted_at timestamptz);
create table public.courier_ratings (id uuid primary key default gen_random_uuid(), task_id uuid,
  courier_id uuid, customer_id uuid, stars int);
create table public.discount_codes (id uuid primary key, code text);
create table public.discount_redemptions (id uuid primary key default gen_random_uuid(), code_id uuid,
  user_id uuid, order_id uuid, amount_saved numeric);
create table public.technician_wallet_entries (technician_id uuid, amount numeric);
create table public.technician_withdrawals (id uuid primary key default gen_random_uuid(),
  technician_id uuid, amount numeric, status text default 'pending');
create table public.technician_locations (technician_id uuid primary key, order_id uuid);
create table public.courier_locations (task_id uuid primary key, order_id uuid, courier_id uuid);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
create table storage.buckets (id text primary key, file_size_limit bigint, allowed_mime_types text[]);

create function public._effective_admin_perms(uid uuid) returns setof text
  language sql stable security definer as $$ select staff from public.users where id = uid and staff is not null $$;
create function public.is_admin(uid uuid) returns boolean language sql stable security definer as
  $$ select coalesce((select is_admin from public.users where id = uid), false) $$;
create function public.has_admin_permission(uid uuid, perm text) returns boolean language sql stable security definer as
  $$ select public.is_admin(uid) or exists (select 1 from public._effective_admin_perms(uid) p where p = perm) $$;
create function public.orders_storage_extract_order_id(p_name text) returns uuid language plpgsql immutable as $$
begin
  return case when p_name like 'orders/%' then split_part(p_name, '/', 2)
              else substring(split_part(p_name, '/', 1) from 6) end::uuid;
exception when others then return null;
end $$;

-- Production policies the migration keeps.
do $$ declare t text; begin
  foreach t in array array['market_listings','market_threads','messages','courier_chat_messages',
    'support_threads','support_messages','reviews','courier_ratings','discount_redemptions',
    'technician_withdrawals','technician_locations','courier_locations','orders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy test_read on public.%I for select using (true)', t);
  end loop;
end $$;
alter table storage.objects enable row level security;
create policy "Users can upload order images" on storage.objects for insert
  with check (bucket_id = 'orders' and auth.uid() is not null);
create policy a on public.market_listings for insert with check (seller_id = auth.uid());
create policy b on public.market_listings for update using (seller_id = auth.uid())
  with check (seller_id = auth.uid() and status in ('draft','pending','sold','hidden_by_owner','delete_requested'));
create policy c on public.market_listings for all using (public.is_admin(auth.uid()));
create policy a on public.market_threads for insert with check (buyer_id = auth.uid());
create policy b on public.market_threads for update using (auth.uid() in (buyer_id, seller_id));
create policy "Users can update own messages" on public.messages for update
  using (sender_id = auth.uid()) with check (sender_id = auth.uid());
create policy a on public.courier_chat_messages for update using (true) with check (true);
create policy a on public.support_threads for insert with check (user_id = auth.uid());
create policy b on public.support_threads for update using (user_id = auth.uid());
create policy a on public.support_messages for insert with check (sender_id = auth.uid());
create policy a on public.reviews for insert with check (user_id = auth.uid());
create policy a on public.courier_ratings for update using (customer_id = auth.uid());
create policy a on public.discount_redemptions for insert with check (user_id = auth.uid());
create policy a on public.technician_withdrawals for insert
  with check (technician_id = auth.uid() and status = 'pending');
grant usage on schema public, auth, storage to anon, authenticated;
grant all on all tables in schema public, storage to anon, authenticated;

\ir ../migrations/20261228122241_content_authorization_hardening.sql
-- The migration must be safe to run twice.
\ir ../migrations/20261228122241_content_authorization_hardening.sql

-- ── Fixtures: 1 customer, 2 technician, 3 stranger, 4 support agent, 5 admin, 6 courier
create function pg_temp.u(n int) returns uuid language sql immutable as
  $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
insert into public.users select pg_temp.u(n), n = 5, case when n = 4 then 'support_management' end
  from generate_series(1, 6) n;
insert into public.orders values
  (pg_temp.u(11), pg_temp.u(1), pg_temp.u(2), 'completed', 'save10', 10),
  (pg_temp.u(12), pg_temp.u(3), null, 'pending', null, 0);
insert into public.delivery_tasks values (pg_temp.u(21), pg_temp.u(11), pg_temp.u(6));
insert into public.discount_codes values (pg_temp.u(31), 'SAVE10');
insert into public.technician_wallet_entries values (pg_temp.u(2), 100);
insert into public.market_listings (id, seller_id, status) values (pg_temp.u(41), pg_temp.u(2), 'live');
insert into public.messages (id, order_id, sender_id, content) values (pg_temp.u(51), pg_temp.u(11), pg_temp.u(1), 'hi');
insert into public.courier_chat_messages (id, task_id, sender_id, content) values (pg_temp.u(52), pg_temp.u(21), pg_temp.u(6), 'yo');
insert into public.support_threads (id, user_id) values (pg_temp.u(61), pg_temp.u(1));
insert into public.courier_ratings (id, courier_id, customer_id, stars) values (pg_temp.u(71), pg_temp.u(6), pg_temp.u(1), 5);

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
  if pg_temp.act(n, stmt) <> 1 then raise exception 'FAIL (no row): %', label; end if;
end $$;
create function pg_temp.ok(label text, cond boolean) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', label; end if; end $$;
\o /dev/null

-- Marketplace
select pg_temp.allowed('seller posts', 1, format('insert into public.market_listings (id, seller_id, status, is_official, admin_notes) values (%L, %L, ''live'', true, ''x'')', pg_temp.u(42), pg_temp.u(1)));
select pg_temp.ok('listing waits for review', (select status = 'pending' and not is_official and admin_notes is null from public.market_listings where id = pg_temp.u(42)));
select pg_temp.allowed('seller edits', 1, format('update public.market_listings set title = ''t'', is_official = true where id = %L', pg_temp.u(42)));
select pg_temp.ok('badge not self-granted', (select title = 't' and not is_official from public.market_listings where id = pg_temp.u(42)));
select pg_temp.allowed('admin certifies', 5, format('update public.market_listings set status = ''live'', is_official = true where id = %L', pg_temp.u(42)));
select pg_temp.ok('admin badge kept', (select is_official from public.market_listings where id = pg_temp.u(42)));
select pg_temp.denied('thread to a non-seller', 1, format('insert into public.market_threads (listing_id, buyer_id, seller_id) values (%L, %L, %L)', pg_temp.u(41), pg_temp.u(1), pg_temp.u(3)));
select pg_temp.allowed('thread to the seller', 1, format('insert into public.market_threads (listing_id, buyer_id, seller_id) values (%L, %L, %L)', pg_temp.u(41), pg_temp.u(1), pg_temp.u(2)));
select pg_temp.denied('swap thread participant', 1, format('update public.market_threads set seller_id = %L', pg_temp.u(3)));
select pg_temp.allowed('clear thread badge', 1, 'update public.market_threads set unread_for_buyer = false');

-- Chats
select pg_temp.denied('move message to another order', 1, format('update public.messages set order_id = %L where id = %L', pg_temp.u(12), pg_temp.u(51)));
select pg_temp.denied('recipient edits message', 2, format('update public.messages set content = ''x'' where id = %L', pg_temp.u(51)));
select pg_temp.denied('stranger marks read', 3, format('update public.messages set is_read = true where id = %L', pg_temp.u(51)));
select pg_temp.allowed('recipient marks read', 2, format('update public.messages set is_read = true where id = %L', pg_temp.u(51)));
select pg_temp.denied('edit courier message', 1, 'update public.courier_chat_messages set content = ''x''');
select pg_temp.allowed('mark courier message read', 1, 'update public.courier_chat_messages set is_read = true');

-- Support
select pg_temp.allowed('customer writes', 1, format('insert into public.support_messages (thread_id, sender_id, is_admin, is_system, content) values (%L, %L, true, true, ''a'')', pg_temp.u(61), pg_temp.u(1)));
select pg_temp.ok('customer is not staff', (select not is_admin and not is_system from public.support_messages where content = 'a'));
select pg_temp.allowed('agent replies', 4, format('insert into public.support_messages (thread_id, sender_id, is_admin, content) values (%L, %L, true, ''b'')', pg_temp.u(61), pg_temp.u(4)));
select pg_temp.ok('agent reply is staff', (select is_admin from public.support_messages where content = 'b'));
select pg_temp.allowed('owner updates thread', 1, format('update public.support_threads set status = ''closed'', assigned_admin_id = %L, unread_for_user = true', pg_temp.u(1)));
select pg_temp.ok('owner only clears badge', (select status = 'open' and assigned_admin_id is null and unread_for_user from public.support_threads));

-- Ratings
select pg_temp.allowed('customer reviews', 1, format('insert into public.reviews (id, order_id, user_id, technician_id, rating) values (%L, %L, %L, %L, 1)', pg_temp.u(81), pg_temp.u(11), pg_temp.u(1), pg_temp.u(3)));
select pg_temp.ok('review lands on the real technician', (select technician_id = pg_temp.u(2) from public.reviews));
select pg_temp.allowed('customer revises', 1, 'update public.reviews set rating = 4, comment = ''ok''');
select pg_temp.denied('review moved', 1, format('update public.reviews set technician_id = %L', pg_temp.u(3)));
update public.reviews set deleted_at = now();
select pg_temp.denied('restore hidden review', 1, 'update public.reviews set deleted_at = null');
select pg_temp.denied('delete hidden review', 1, 'delete from public.reviews');
select pg_temp.allowed('change stars', 1, 'update public.courier_ratings set stars = 3');
select pg_temp.denied('move courier rating', 1, format('update public.courier_ratings set courier_id = %L', pg_temp.u(3)));

-- Money
select pg_temp.denied('redeem without order', 3, format('insert into public.discount_redemptions (code_id, user_id, amount_saved) values (%L, %L, 999)', pg_temp.u(31), pg_temp.u(3)));
select pg_temp.allowed('redeem own order', 1, format('insert into public.discount_redemptions (code_id, user_id, order_id, amount_saved) values (%L, %L, %L, 999)', pg_temp.u(31), pg_temp.u(1), pg_temp.u(11)));
select pg_temp.ok('amount from order', (select amount_saved = 10 from public.discount_redemptions));
select pg_temp.denied('withdraw too much', 2, format('insert into public.technician_withdrawals (technician_id, amount) values (%L, 101)', pg_temp.u(2)));
select pg_temp.allowed('withdraw', 2, format('insert into public.technician_withdrawals (technician_id, amount) values (%L, 60)', pg_temp.u(2)));
select pg_temp.denied('withdraw twice', 2, format('insert into public.technician_withdrawals (technician_id, amount) values (%L, 60)', pg_temp.u(2)));

-- Live location
select pg_temp.denied('fake technician location', 3, format('insert into public.technician_locations values (%L, %L)', pg_temp.u(3), pg_temp.u(11)));
select pg_temp.allowed('technician location', 2, format('insert into public.technician_locations values (%L, %L) on conflict (technician_id) do update set order_id = excluded.order_id', pg_temp.u(2), pg_temp.u(11)));
select pg_temp.denied('fake courier location', 3, format('insert into public.courier_locations values (%L, %L, %L)', pg_temp.u(21), pg_temp.u(11), pg_temp.u(3)));
select pg_temp.allowed('courier location', 6, format('insert into public.courier_locations values (%1$L, %2$L, %3$L) on conflict (task_id) do update set order_id = excluded.order_id', pg_temp.u(21), pg_temp.u(11), pg_temp.u(6)));

-- Storage
create function pg_temp.up(n text) returns text language sql as
  $$ select format('insert into storage.objects (bucket_id, name) values (''orders'', %L)', n) $$;
select pg_temp.allowed('own folder', 1, pg_temp.up(pg_temp.u(1) || '/1/0-1.jpg'));
select pg_temp.denied('another user folder', 3, pg_temp.up(pg_temp.u(1) || '/1/0-1.jpg'));
select pg_temp.denied('no folder', 3, pg_temp.up('x.jpg'));
select pg_temp.allowed('technician repair photo', 2, pg_temp.up('orders/' || pg_temp.u(11) || '/before/0.jpg'));
select pg_temp.denied('customer repair photo', 1, pg_temp.up('orders/' || pg_temp.u(11) || '/before/0.jpg'));
select pg_temp.allowed('chat photo', 1, pg_temp.up('chat-' || pg_temp.u(11) || '/0.jpg'));
select pg_temp.denied('stranger chat photo', 3, pg_temp.up('chat-' || pg_temp.u(11) || '/0.jpg'));
select pg_temp.denied('malformed order folder', 3, pg_temp.up('chat-nope/0.jpg'));
select pg_temp.denied('read admin permissions', 3, format('select public._effective_admin_perms(%L)', pg_temp.u(4)));
\o
\echo 'content_authorization: all checks passed'
