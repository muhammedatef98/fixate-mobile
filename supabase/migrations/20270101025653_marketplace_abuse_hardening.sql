-- Marketplace abuse hardening.
--
-- Closes paths a signed-in user could reach by calling the API directly:
--   • inflating the estimate so a percentage code wipes out the whole price
--   • naming their own add-on prices or skipping the delivery fee
--   • reading customers' phone numbers / profiles from open requests
--   • acting through the API after the account was suspended
--   • forging likes, report counters and comment author names
--   • staff managers promoting themselves to full admin
--   • pushing to raw device tokens with the public key (see push-dispatch)
-- and makes technician cards show real ratings and completed jobs.

-- ── Helpers (not callable through the API) ─────────────────────────────────

-- A percentage code is worth its percentage of the price actually agreed.
create or replace function public._capped_discount(p_code text, p_discount numeric, p_price numeric)
returns numeric language sql stable security definer set search_path = '' as $$
  select least(coalesce(p_discount, 0), p_price, coalesce((
    select case when c.discount_type = 'percent'
      then least(round(p_price * c.discount_value / 100.0, 2), coalesce(nullif(c.max_discount, 0), p_price))
      else c.discount_value end
    from public.discount_codes c where upper(c.code) = upper(trim(p_code))), p_price));
$$;

-- Lowest delivery fee the app can quote for this order: the cheapest listed
-- fee of its city (any covered city when unknown). Unpriced places use the
-- distance ladder, which starts at 10 SAR (utils/deliveryFee).
create or replace function public._min_delivery_fee(o public.orders)
returns numeric language sql stable security definer set search_path = '' as $$
  select case
    when coalesce(o.fulfillment_type, o.service_type) = 'personal_handoff'
      or exists (select 1 from public.platform_settings s
        where (s.key = 'free_delivery_enabled' and s.value #>> '{}' = 'true')
           or (s.key = 'free_delivery_promo_code' and coalesce(trim(s.value #>> '{}'), '') <> ''))
    then 0
    else coalesce((
      with cities as (
        select c.id, c.delivery_fee from public.service_area_cities c
        where c.enabled and (c.name_en = o.delivery_area or not exists (
          select 1 from public.service_area_cities k where k.enabled and k.name_en = o.delivery_area))
      )
      select min(coalesce(nullif(f.fee, 0), 10)) from (
        select delivery_fee as fee from cities
        union all
        select n.delivery_fee from public.service_area_neighborhoods n
        join cities c on c.id = n.city_id where n.enabled and n.delivery_fee is not null
      ) f), 10)
  end;
$$;

create or replace function public._phone_on_file(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select nullif(trim(u.phone), '') from public.users u where u.id = p_user),
    (select '+' || ltrim(nullif(a.phone, ''), '+') from auth.users a where a.id = p_user));
$$;

-- Replaces each add-on with its catalog entry, so neither the name nor the
-- price comes from the client. An empty catalog means the app is using its
-- built-in list, which the server cannot check.
create or replace function public._catalog_addons(p_items jsonb, p_kind text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_item jsonb;
  v_row public.pricing_addons%rowtype;
  v_out jsonb := '[]'::jsonb;
begin
  if coalesce(p_items, 'null'::jsonb) in ('null'::jsonb, '[]'::jsonb)
     or not exists (select 1 from public.pricing_addons where kind = p_kind and active) then
    return p_items;
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    -- The same item can cost more for some device types: keep the matching
    -- price, otherwise fall back to the cheapest real one.
    select * into v_row from public.pricing_addons a
    where a.kind = p_kind and a.active and a.item_key = v_item ->> 'id'
    order by (a.price = (v_item ->> 'price')::numeric) desc, a.price limit 1;
    if not found then
      raise exception 'invalid_addon' using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'id', v_row.item_key, 'name_ar', v_row.name_ar, 'name_en', v_row.name_en, 'price', v_row.price));
  end loop;
  return v_out;
end $$;

revoke all on function public._capped_discount(text, numeric, numeric) from public, anon, authenticated;
revoke all on function public._min_delivery_fee(public.orders) from public, anon, authenticated;
revoke all on function public._phone_on_file(uuid) from public, anon, authenticated;
revoke all on function public._catalog_addons(jsonb, text) from public, anon, authenticated;

-- ── New requests ───────────────────────────────────────────────────────────

create or replace function public.orders_normalize_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.is_admin(auth.uid()) then
    return new;
  end if;
  new.accessories := public._catalog_addons(new.accessories, 'accessory');
  new.protection_addons := public._catalog_addons(new.protection_addons, 'protection');
  -- Every approved technician can read an open request. The number is filled
  -- back in when the customer accepts one of them.
  if public._phone_on_file(new.user_id) is not null then
    new.customer_phone := null;
  end if;
  return new;
end $$;
drop trigger if exists orders_normalize_insert_trg on public.orders;
create trigger orders_normalize_insert_trg before insert on public.orders
  for each row execute function public.orders_normalize_insert();

CREATE OR REPLACE FUNCTION public.orders_fill_technician_phone()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.technician_id is null then
    new.technician_phone := null;
  else
    select coalesce(nullif(trim(t.phone), ''), new.technician_phone)
      into new.technician_phone
      from (select 1) one
      left join public.technicians t on t.user_id = new.technician_id;
  end if;
  -- Hidden from technicians while the request was open; needed from here on.
  if new.technician_id is not null and nullif(trim(new.customer_phone), '') is null then
    new.customer_phone := public._phone_on_file(new.user_id);
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.accept_order_offer(p_offer_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_offer public.order_offers%rowtype;
  v_order public.orders%rowtype;
  v_fulfillment text;
  v_total numeric;
  v_mode text;
  v_due numeric;
  v_customer_name text;
  v_tech_name text;
  v_tech_phone text;
begin
  select * into v_offer from public.order_offers where id = p_offer_id;
  if not found then
    raise exception 'offer_not_found';
  end if;

  select * into v_order from public.orders where id = v_offer.order_id for update;
  if v_order.user_id is distinct from auth.uid() then
    raise exception 'not_order_owner';
  end if;
  if v_order.status <> 'pending' or v_order.technician_id is not null then
    raise exception 'order_no_longer_open';
  end if;

  select * into v_offer from public.order_offers where id = p_offer_id for update;
  if v_offer.status <> 'pending' then
    raise exception 'offer_no_longer_open';
  end if;

  v_order.accepted_offer_amount := v_offer.amount;
  v_order.discount_amount := public._capped_discount(v_order.discount_code, v_order.discount_amount, v_offer.amount);
  v_order.delivery_fee := greatest(coalesce(v_order.delivery_fee, 0), public._min_delivery_fee(v_order));
  v_total := public.order_customer_total(v_order);
  select p.mode, p.due into v_mode, v_due from public.payment_upfront_due(v_total) p;

  update public.orders
    set technician_id = v_offer.technician_id,
        status = 'awaiting_payment',
        accepted_offer_amount = v_offer.amount,
      discount_amount = v_order.discount_amount,
      delivery_fee = v_order.delivery_fee,
        payment_mode = v_mode,
        upfront_amount_due = v_due,
        updated_at = now()
    where id = v_order.id
  returning * into v_order;

  update public.order_offers
    set status = 'accepted', decided_at = now(), updated_at = now()
    where id = v_offer.id;

  update public.order_offers
    set status = 'expired', decided_at = now(), updated_at = now()
    where order_id = v_order.id
      and id <> v_offer.id
      and status = 'pending';

  v_fulfillment := coalesce(v_order.fulfillment_type, v_order.service_type);
  if v_fulfillment in ('pickup', 'pickup_delivery') then
    select name into v_customer_name from public.users where id = v_order.user_id;
    select u.name, u.phone into v_tech_name, v_tech_phone
      from public.users u
      where u.id = v_offer.technician_id;

    insert into public.delivery_tasks (
      order_id, task_type, status,
      pickup_address, pickup_latitude, pickup_longitude,
      pickup_contact_name, pickup_contact_phone,
      dropoff_contact_name, dropoff_contact_phone,
      notes
    ) values (
      v_order.id, 'pickup', 'available',
      v_order.address, v_order.latitude, v_order.longitude,
      v_customer_name, v_order.customer_phone,
      v_tech_name, v_tech_phone,
      'Pickup the device from the customer and deliver it to the assigned technician.'
    )
    on conflict (order_id, task_type) do nothing;
  end if;

  return v_order.id;
end;
$function$;

-- A technician reads a customer's profile only once they share an order.
drop policy if exists users_select_merged on public.users;
create policy users_select_merged on public.users for select to authenticated using (
  public.is_admin((select auth.uid()))
  or (select auth.uid()) = id
  or exists (select 1 from public.orders o
    where o.user_id = users.id and o.technician_id = (select auth.uid()))
);

-- ── Suspended accounts ─────────────────────────────────────────────────────
-- The app shows a lock screen; this makes the server agree. Support stays open.

create or replace function public.reject_blocked_account()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.users u
    where u.id = auth.uid() and u.account_status in ('suspended', 'blocked')) then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['orders', 'order_offers', 'messages', 'courier_chat_messages', 'reviews',
    'market_listings', 'market_threads', 'market_messages', 'market_comments',
    'community_posts', 'community_comments', 'technician_withdrawals'] loop
    execute format('drop trigger if exists aa_reject_blocked_account_trg on public.%I', t);
    execute format('create trigger aa_reject_blocked_account_trg before insert on public.%I
      for each row execute function public.reject_blocked_account()', t);
  end loop;
end $$;
drop trigger if exists aa_reject_blocked_account_trg on public.delivery_tasks;
create trigger aa_reject_blocked_account_trg before update of courier_id on public.delivery_tasks
  for each row execute function public.reject_blocked_account();

-- ── Community and market comments ──────────────────────────────────────────

-- Counters are maintained by triggers; the author may only edit the text.
create or replace function public.guard_community_content()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_editable constant text[] := array['content', 'image_url', 'tag'];
begin
  if not public.is_direct_api_write() or public.is_admin(auth.uid()) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.likes_count := 0;
    new.created_at := now();
    if tg_table_name = 'community_posts' then
      new.comments_count := 0;
      new.report_count := 0;
    end if;
  elsif (to_jsonb(new) - v_editable) is distinct from (to_jsonb(old) - v_editable) then
    raise exception 'forbidden: only the content can change' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists guard_community_content_trg on public.community_posts;
create trigger guard_community_content_trg before insert or update on public.community_posts
  for each row execute function public.guard_community_content();
drop trigger if exists guard_community_content_trg on public.community_comments;
create trigger guard_community_content_trg before insert or update on public.community_comments
  for each row execute function public.guard_community_content();

-- Suspended technicians lose the community along with everything else.
create or replace function public.is_technician(uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.technicians t where t.user_id = uid and t.deleted_at is null
    and coalesce(t.technician_status, 'active') not in ('suspended', 'excluded'));
$$;

create or replace function public.stamp_market_comment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    select c.name into new.author_name from public.user_public_cards c where c.id = new.user_id;
    new.created_at := now();
  end if;
  return new;
end $$;
drop trigger if exists stamp_market_comment_trg on public.market_comments;
create trigger stamp_market_comment_trg before insert on public.market_comments
  for each row execute function public.stamp_market_comment();

-- ── Verified identity ──────────────────────────────────────────────────────
-- Approved documents can only be replaced by sending them for review again.

create or replace function public.guard_verified_identity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.is_direct_api_write() and not public.is_admin(auth.uid())
     and old.verification_status = 'approved' and new.verification_status = 'approved'
     and exists (select 1 from unnest(array['national_id', 'id_document_url', 'certificate_url', 'id_number',
       'driver_license_number', 'vehicle_registration_number', 'license_image_url',
       'registration_image_url', 'id_image_url', 'selfie_url']) k
       where to_jsonb(new) -> k is distinct from to_jsonb(old) -> k) then
    raise exception 'forbidden: verified documents need a new review' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists guard_verified_identity_trg on public.technicians;
create trigger guard_verified_identity_trg before update on public.technicians
  for each row execute function public.guard_verified_identity();
drop trigger if exists guard_verified_identity_trg on public.couriers;
create trigger guard_verified_identity_trg before update on public.couriers
  for each row execute function public.guard_verified_identity();

-- ── Staff roles ────────────────────────────────────────────────────────────
-- Only a full admin hands out, edits or removes full-admin power.

create or replace function public.guard_admin_escalation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_rows jsonb[] := array[]::jsonb[];
  v_row jsonb;
begin
  if auth.uid() is null or public.is_admin(auth.uid()) then
    return coalesce(new, old);
  end if;
  if tg_op <> 'DELETE' then v_rows := v_rows || to_jsonb(new); end if;
  if tg_op <> 'INSERT' then v_rows := v_rows || to_jsonb(old); end if;
  foreach v_row in array v_rows loop
    if v_row ->> 'permission_key' in ('full_admin_access', 'staff_management')
       or coalesce((v_row ->> 'is_system')::boolean, false)
       or (v_row ->> 'user_id')::uuid = auth.uid()
       or exists (select 1 from public.admin_role_permissions p
         where p.role_id = coalesce(v_row ->> 'role_id', case when tg_table_name = 'admin_roles' then v_row ->> 'id' end)::uuid
           and p.permission_key in ('full_admin_access', 'staff_management'))
       or exists (select 1 from public.admin_staff s
         where s.id = (v_row ->> 'staff_id')::uuid and s.user_id = auth.uid()) then
      raise exception 'forbidden: full admin only' using errcode = '42501';
    end if;
  end loop;
  return coalesce(new, old);
end $$;
do $$ declare t text; begin
  foreach t in array array['admin_staff', 'admin_staff_permission_overrides', 'admin_role_permissions', 'admin_roles'] loop
    execute format('drop trigger if exists guard_admin_escalation_trg on public.%I', t);
    execute format('create trigger guard_admin_escalation_trg before insert or update or delete on public.%I
      for each row execute function public.guard_admin_escalation()', t);
  end loop;
end $$;

-- Audit rows are written by the staff RPCs, never by hand.
drop policy if exists "staff_mgmt insert audit" on public.admin_audit_log;

-- ── Technician cards: real rating and completed jobs ───────────────────────
-- technicians.rating / total_jobs are never updated, so customers comparing
-- offers saw 0 for everyone.

create or replace function public.get_technician_cards(p_user_ids uuid[] default null::uuid[])
returns table(user_id uuid, full_name text, avatar_url text, specialization text[], rating numeric,
  total_jobs integer, available boolean, city text)
language sql stable security definer set search_path = '' as $$
  select t.user_id, coalesce(nullif(trim(c.name), ''), t.full_name), c.avatar_url,
         t.specialization, r.rating, j.jobs, t.available, t.city
  from public.technicians t
  left join public.user_public_cards c on c.id = t.user_id
  cross join lateral (select coalesce(round(avg(v.rating), 1), 0) as rating
    from public.reviews v where v.technician_id = t.user_id and v.deleted_at is null) r
  cross join lateral (select count(*)::int as jobs
    from public.orders o where o.technician_id = t.user_id and o.status = 'completed') j
  where t.deleted_at is null
    and case
      when p_user_ids is null then t.available and public.is_approved_technician(t.user_id)
      else t.user_id = any (p_user_ids)
    end
  order by r.rating desc, j.jobs desc
  limit 200;
$$;

-- ── Push dispatch ──────────────────────────────────────────────────────────

-- Single-use pass that lets the scheduler (and only it) send to raw tokens.
create table if not exists public.push_dispatch_tickets (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
-- One "new request" announcement per order.
create table if not exists public.push_order_announcements (
  order_id uuid primary key references public.orders (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.push_dispatch_tickets enable row level security;
alter table public.push_order_announcements enable row level security;
revoke all on public.push_dispatch_tickets, public.push_order_announcements from anon, authenticated;

CREATE OR REPLACE FUNCTION public.process_due_scheduled_notifications()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  r record;
  v_pref_col text;
  v_tokens text[];
  v_ticket uuid;
  v_anon text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdwdWNpc2p4ZWN1cGN5b3N1bWd5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjU1NjY1NTEsImV4cCI6MjA4MTE0MjU1MX0.dPN6rdv6R5DF_8GdeP5DmNvoj0tecFAcfqVFgN68QkE';
  v_url text := 'https://gpucisjxecupcyosumgy.supabase.co/functions/v1/push-dispatch';
begin
  for r in
    select * from public.scheduled_notifications
    where is_sent = false and scheduled_at <= now()
    order by scheduled_at asc
    limit 50
  loop
    v_pref_col := case r.category
      when 'promo' then 'promotions'
      when 'announcement' then 'system_announcements'
      when 'order' then 'order_updates'
      when 'arrival' then 'technician_arrival'
      else null end;

    insert into public.notifications (user_id, title_ar, title_en, body_ar, body_en, type, related_id)
    select u.id, r.title, r.title, r.body, r.body,
           case when r.category = 'promo' then 'promo' else 'general' end, null
    from public.users u
    left join public.notification_preferences np on np.user_id = u.id
    where (
      r.audience = 'all'
      or (r.audience = 'customers' and (u.role = 'customer' or u.role is null))
      or (r.audience = 'technicians' and u.role = 'technician')
    )
    and (
      v_pref_col is null
      or coalesce(
           case v_pref_col
             when 'promotions' then np.promotions
             when 'system_announcements' then np.system_announcements
             when 'order_updates' then np.order_updates
             when 'technician_arrival' then np.technician_arrival
           end, true)
    );

    select array_agg(u.push_token) into v_tokens
    from public.users u
    left join public.notification_preferences np on np.user_id = u.id
    where u.push_token is not null
      and (
        r.audience = 'all'
        or (r.audience = 'customers' and (u.role = 'customer' or u.role is null))
        or (r.audience = 'technicians' and u.role = 'technician')
      )
      and coalesce(np.push_enabled, true)
      and (
        v_pref_col is null
        or coalesce(
             case v_pref_col
               when 'promotions' then np.promotions
               when 'system_announcements' then np.system_announcements
               when 'order_updates' then np.order_updates
               when 'technician_arrival' then np.technician_arrival
             end, true)
      );

    if v_tokens is not null and array_length(v_tokens, 1) > 0 then
      insert into public.push_dispatch_tickets default values returning id into v_ticket;
      perform net.http_post(
        url := v_url,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || v_anon,
          'apikey', v_anon
        ),
        body := jsonb_build_object(
          'tokens', to_jsonb(v_tokens),
          'title', r.title,
          'body', r.body,
          'data', coalesce(r.data, '{}'::jsonb),
          'ticket', v_ticket
        )
      );
    end if;

    if r.recurrence = 'daily' then
      update public.scheduled_notifications set scheduled_at = scheduled_at + interval '1 day' where id = r.id;
    elsif r.recurrence = 'weekly' then
      update public.scheduled_notifications set scheduled_at = scheduled_at + interval '7 days' where id = r.id;
    else
      update public.scheduled_notifications set is_sent = true, sent_at = now() where id = r.id;
    end if;
  end loop;
end;
$function$;

-- ── Least privilege ────────────────────────────────────────────────────────

-- Codes are for signed-in customers; the public key could list them all.
alter policy discount_codes_read_active on public.discount_codes to authenticated;

-- RLS does not cover TRUNCATE. Nothing in the app needs these.
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, trigger, references on tables from anon, authenticated;
revoke execute on function public.cleanup_expired_otps() from public, anon, authenticated;
