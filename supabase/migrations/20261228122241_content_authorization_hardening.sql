-- Content authorization hardening.
--
-- Closes write paths where RLS checked *who* wrote a row but not *what* was
-- written: self-published "certified" listings, messages moved into other
-- people's chats, support replies posing as staff, fake live locations, and
-- uploads into other customers' order folders.
--
-- Guards are SECURITY INVOKER triggers, so current_user is authenticated/anon
-- only for direct API writes; RPCs, cron and the service role pass through.
-- Policies use SECURITY DEFINER helpers, never cross-table subqueries.

-- ── Helpers ────────────────────────────────────────────────────────────────

create or replace function public.is_direct_api_write()
returns boolean language sql stable set search_path = '' as $$
  select current_user in ('authenticated', 'anon');
$$;

create or replace function public.is_order_participant(p_order_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.orders o
    where o.id = p_order_id and auth.uid() in (o.user_id, o.technician_id)
  );
$$;

create or replace function public.is_order_technician(p_order_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.orders o
    where o.id = p_order_id and o.technician_id = auth.uid()
  );
$$;

create or replace function public.is_task_courier(p_task_id uuid, p_order_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.delivery_tasks t
    where t.id = p_task_id and t.order_id = p_order_id and t.courier_id = auth.uid()
  );
$$;

-- Upload folders the app uses in the private `orders` bucket.
create or replace function public.can_upload_order_file(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then false
    when public.is_admin(auth.uid()) then true
    when p_name like 'orders/%' then
      public.is_order_technician(public.orders_storage_extract_order_id(p_name))
    when p_name like 'chat-%' then
      public.is_order_participant(public.orders_storage_extract_order_id(p_name))
    when p_name like 'market/%' then split_part(p_name, '/', 2) = auth.uid()::text
    else split_part(p_name, '/', 1) = auth.uid()::text and p_name like '%/%'
  end;
$$;

revoke all on function public.is_direct_api_write() from public;
revoke all on function public.is_order_participant(uuid) from public, anon;
revoke all on function public.is_order_technician(uuid) from public, anon;
revoke all on function public.is_task_courier(uuid, uuid) from public, anon;
revoke all on function public.can_upload_order_file(text) from public, anon;
grant execute on function public.is_direct_api_write() to anon, authenticated, service_role;
grant execute on function public.is_order_participant(uuid) to authenticated, service_role;
grant execute on function public.is_order_technician(uuid) to authenticated, service_role;
grant execute on function public.is_task_courier(uuid, uuid) to authenticated, service_role;
grant execute on function public.can_upload_order_file(text) to authenticated, service_role;

-- Only SECURITY DEFINER functions need this; callers could read anyone's
-- admin permissions with it.
revoke all on function public._effective_admin_perms(uuid) from public, anon, authenticated;

-- ── Marketplace ────────────────────────────────────────────────────────────

create or replace function public.guard_market_listing()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_direct_api_write() or public.is_admin(auth.uid()) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status is distinct from 'draft' then
      new.status := 'pending';
    end if;
    new.is_official := false;
    new.moderation_reason := null;
    new.admin_notes := null;
    new.archived_at := null;
    return new;
  end if;
  new.seller_id := old.seller_id;
  new.is_official := old.is_official;
  new.moderation_reason := old.moderation_reason;
  new.admin_notes := old.admin_notes;
  new.archived_at := old.archived_at;
  new.created_at := old.created_at;
  return new;
end;
$$;
drop trigger if exists guard_market_listing_trg on public.market_listings;
create trigger guard_market_listing_trg before insert or update on public.market_listings
  for each row execute function public.guard_market_listing();

create or replace function public.guard_market_thread()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_flags constant text[] := array['unread_for_buyer', 'unread_for_seller',
    'last_read_at_buyer', 'last_read_at_seller', 'archived_for_buyer', 'archived_for_seller'];
begin
  if not public.is_direct_api_write() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.market_listings l
                   where l.id = new.listing_id and l.seller_id = new.seller_id) then
      raise exception 'seller does not own this listing' using errcode = '42501';
    end if;
    new.last_message_preview := null;
    return new;
  end if;
  if (to_jsonb(new) - v_flags) is distinct from (to_jsonb(old) - v_flags) then
    raise exception 'forbidden: thread participants cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_market_thread_trg on public.market_threads;
create trigger guard_market_thread_trg before insert or update on public.market_threads
  for each row execute function public.guard_market_thread();

-- ── Order and courier chat: sent messages are immutable ────────────────────

create or replace function public.guard_sent_message()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.is_direct_api_write()
     and (to_jsonb(new) - 'is_read') is distinct from (to_jsonb(old) - 'is_read') then
    raise exception 'forbidden: sent messages cannot be edited' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_sent_message_trg on public.messages;
create trigger guard_sent_message_trg before update on public.messages
  for each row execute function public.guard_sent_message();
drop trigger if exists guard_sent_message_trg on public.courier_chat_messages;
create trigger guard_sent_message_trg before update on public.courier_chat_messages
  for each row execute function public.guard_sent_message();

-- The recipient could never mark a message read: only its sender could update
-- the row, so unread badges never cleared.
drop policy if exists "Users can update own messages" on public.messages;
drop policy if exists "Participants mark messages read" on public.messages;
create policy "Participants mark messages read" on public.messages
  for update to authenticated
  using (public.is_order_participant(order_id))
  with check (public.is_order_participant(order_id));

-- ── Support ────────────────────────────────────────────────────────────────

create or replace function public.guard_support_message()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_direct_api_write()
     or public.has_admin_permission(auth.uid(), 'support_management') then
    return new;
  end if;
  new.is_admin := false;
  new.is_system := false;
  new.created_at := now();
  return new;
end;
$$;
drop trigger if exists guard_support_message_trg on public.support_messages;
create trigger guard_support_message_trg before insert on public.support_messages
  for each row execute function public.guard_support_message();

create or replace function public.guard_support_thread()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_unread boolean := new.unread_for_user;
  v_subject text := new.subject;
begin
  if not public.is_direct_api_write()
     or public.has_admin_permission(auth.uid(), 'support_management') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'open';
    new.closed_at := null;
    new.closed_reason := null;
    new.assigned_admin_id := null;
    new.assigned_at := null;
    new.last_admin_id := null;
    new.auto_reply_sent := false;
    new.internal_note := null;
    new.warned_at := null;
    return new;
  end if;
  -- Closing goes through support_close_thread(); owners only clear their badge.
  new := old;
  new.unread_for_user := v_unread;
  new.subject := v_subject;
  return new;
end;
$$;
drop trigger if exists guard_support_thread_trg on public.support_threads;
create trigger guard_support_thread_trg before insert or update on public.support_threads
  for each row execute function public.guard_support_thread();

-- ── Ratings ────────────────────────────────────────────────────────────────

create or replace function public.guard_review()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_direct_api_write() or public.is_admin(auth.uid()) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    -- The rating always lands on whoever did the job.
    select o.technician_id into new.technician_id
      from public.orders o where o.id = new.order_id;
    new.deleted_at := null;
    new.created_at := now();
    return new;
  end if;
  if (to_jsonb(new) - array['rating', 'comment'])
     is distinct from (to_jsonb(old) - array['rating', 'comment']) then
    raise exception 'forbidden: only the rating and comment can change' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_review_trg on public.reviews;
create trigger guard_review_trg before insert or update on public.reviews
  for each row execute function public.guard_review();

-- A review hidden by moderation must not be edited, or deleted and re-posted.
drop policy if exists "Users can delete own reviews" on public.reviews;
create policy "Users can delete own reviews" on public.reviews
  for delete using ((select auth.uid()) = user_id and deleted_at is null);
drop policy if exists reviews_update_merged on public.reviews;
create policy reviews_update_merged on public.reviews
  for update using ((select auth.uid()) = user_id and deleted_at is null)
  with check ((select auth.uid()) = user_id);

create or replace function public.guard_courier_rating()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.is_direct_api_write()
     and (to_jsonb(new) - 'stars') is distinct from (to_jsonb(old) - 'stars') then
    raise exception 'forbidden: only the stars can change' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_courier_rating_trg on public.courier_ratings;
create trigger guard_courier_rating_trg before update on public.courier_ratings
  for each row execute function public.guard_courier_rating();

-- ── Money ──────────────────────────────────────────────────────────────────

create or replace function public.guard_discount_redemption()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_saved numeric;
begin
  if not public.is_direct_api_write() then
    return new;
  end if;
  select o.discount_amount into v_saved
    from public.orders o
    join public.discount_codes c on upper(c.code) = upper(trim(o.discount_code))
    where o.id = new.order_id and o.user_id = new.user_id and c.id = new.code_id;
  if coalesce(v_saved, 0) <= 0 then
    raise exception 'forbidden: this order did not use the code' using errcode = '42501';
  end if;
  new.amount_saved := v_saved;
  return new;
end;
$$;
drop trigger if exists guard_discount_redemption_trg on public.discount_redemptions;
create trigger guard_discount_redemption_trg before insert on public.discount_redemptions
  for each row execute function public.guard_discount_redemption();

create or replace function public.guard_technician_withdrawal()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_available numeric;
begin
  if not public.is_direct_api_write() then
    return new;
  end if;
  -- One request at a time per technician, so two cannot spend one balance.
  perform pg_advisory_xact_lock(hashtextextended('withdrawal:' || new.technician_id::text, 0));
  select coalesce((select sum(e.amount) from public.technician_wallet_entries e
                   where e.technician_id = new.technician_id), 0)
       - coalesce((select sum(w.amount) from public.technician_withdrawals w
                   where w.technician_id = new.technician_id
                     and w.status in ('pending', 'approved')), 0)
    into v_available;
  if new.amount > v_available then
    raise exception 'insufficient_balance' using errcode = '22023';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_technician_withdrawal_trg on public.technician_withdrawals;
create trigger guard_technician_withdrawal_trg before insert on public.technician_withdrawals
  for each row execute function public.guard_technician_withdrawal();

-- ── Live location: only for an order you are working on ────────────────────

drop policy if exists "Technician writes own location" on public.technician_locations;
create policy "Technician writes own location" on public.technician_locations
  for all using ((select auth.uid()) = technician_id)
  with check ((select auth.uid()) = technician_id
              and (order_id is null or public.is_order_technician(order_id)));

drop policy if exists "Courier upserts own location" on public.courier_locations;
create policy "Courier upserts own location" on public.courier_locations
  for insert to authenticated
  with check (courier_id = (select auth.uid()) and public.is_task_courier(task_id, order_id));
drop policy if exists "Courier updates own location" on public.courier_locations;
create policy "Courier updates own location" on public.courier_locations
  for update to authenticated
  using (courier_id = (select auth.uid()))
  with check (courier_id = (select auth.uid()) and public.is_task_courier(task_id, order_id));

-- ── Storage ────────────────────────────────────────────────────────────────

drop policy if exists "Users can upload order images" on storage.objects;
create policy "Users can upload order images" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'orders' and public.can_upload_order_file(name));

-- Without a type list the public buckets would host any file, HTML included.
update storage.buckets
  set file_size_limit = 15728640,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
  where id in ('avatars', 'market-images', 'community', 'offers');
update storage.buckets
  set file_size_limit = 15728640,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
  where id = 'technician-docs';
update storage.buckets
  set file_size_limit = 52428800,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'video/mp4']
  where id = 'orders';
