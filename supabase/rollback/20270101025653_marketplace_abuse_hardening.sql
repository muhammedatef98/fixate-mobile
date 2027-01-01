-- Rollback for 20270101025653_marketplace_abuse_hardening. Run only to undo it.
-- First redeploy push-dispatch from supabase/rollback/push-dispatch.v15.ts.txt.
begin;

drop trigger if exists orders_normalize_insert_trg on public.orders;

drop trigger if exists stamp_market_comment_trg on public.market_comments;

drop trigger if exists guard_community_content_trg on public.community_posts;

drop trigger if exists guard_community_content_trg on public.community_comments;

drop trigger if exists guard_verified_identity_trg on public.technicians;

drop trigger if exists guard_verified_identity_trg on public.couriers;

drop trigger if exists guard_admin_escalation_trg on public.admin_staff;

drop trigger if exists guard_admin_escalation_trg on public.admin_staff_permission_overrides;

drop trigger if exists guard_admin_escalation_trg on public.admin_role_permissions;

drop trigger if exists guard_admin_escalation_trg on public.admin_roles;

drop trigger if exists aa_reject_blocked_account_trg on public.orders;

drop trigger if exists aa_reject_blocked_account_trg on public.order_offers;

drop trigger if exists aa_reject_blocked_account_trg on public.messages;

drop trigger if exists aa_reject_blocked_account_trg on public.courier_chat_messages;

drop trigger if exists aa_reject_blocked_account_trg on public.reviews;

drop trigger if exists aa_reject_blocked_account_trg on public.market_listings;

drop trigger if exists aa_reject_blocked_account_trg on public.market_threads;

drop trigger if exists aa_reject_blocked_account_trg on public.market_messages;

drop trigger if exists aa_reject_blocked_account_trg on public.market_comments;

drop trigger if exists aa_reject_blocked_account_trg on public.community_posts;

drop trigger if exists aa_reject_blocked_account_trg on public.community_comments;

drop trigger if exists aa_reject_blocked_account_trg on public.technician_withdrawals;

drop trigger if exists aa_reject_blocked_account_trg on public.delivery_tasks;

CREATE OR REPLACE FUNCTION public.is_technician(uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.technicians t where t.user_id = uid);
$function$;

CREATE OR REPLACE FUNCTION public.cleanup_expired_otps()
 RETURNS void
 LANGUAGE sql
 SET search_path TO 'public', 'pg_temp'
AS $function$
  DELETE FROM public.otp_codes WHERE expires_at < NOW() - INTERVAL '1 hour';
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
  v_total := public.order_customer_total(v_order);
  select p.mode, p.due into v_mode, v_due from public.payment_upfront_due(v_total) p;

  update public.orders
    set technician_id = v_offer.technician_id,
        status = 'awaiting_payment',
        accepted_offer_amount = v_offer.amount,
        payment_mode = v_mode,
        upfront_amount_due = v_due,
        updated_at = now()
    where id = v_order.id;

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

CREATE OR REPLACE FUNCTION public.get_technician_cards(p_user_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(user_id uuid, full_name text, avatar_url text, specialization text[], rating numeric, total_jobs integer, available boolean, city text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select t.user_id, coalesce(nullif(trim(c.name), ''), t.full_name), c.avatar_url,
         t.specialization, t.rating, t.total_jobs, t.available, t.city
  from public.technicians t
  left join public.public_user_cards c on c.id = t.user_id
  where t.deleted_at is null
    and case
      when p_user_ids is null then
        t.available and public.is_approved_technician(t.user_id)
      else t.user_id = any (p_user_ids)
    end
  order by t.rating desc nulls last
  limit 200;
$function$;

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
  return new;
end;
$function$;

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
          'data', coalesce(r.data, '{}'::jsonb)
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

drop policy if exists "users_select_merged" on public.users;
create policy "users_select_merged" on public.users for select to authenticated using ((is_admin(( SELECT auth.uid() AS uid)) OR (( SELECT auth.uid() AS uid) = id) OR (EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.user_id = users.id) AND ((o.technician_id = ( SELECT auth.uid() AS uid)) OR ((o.technician_id IS NULL) AND (o.status = 'pending'::text) AND is_approved_technician(( SELECT auth.uid() AS uid)))))))));

drop policy if exists "discount_codes_read_active" on public.discount_codes;
create policy "discount_codes_read_active" on public.discount_codes for select to public using (((is_active = true) AND ((starts_at IS NULL) OR (starts_at <= now())) AND ((expires_at IS NULL) OR (expires_at > now()))));

drop policy if exists "staff_mgmt insert audit" on public.admin_audit_log;
create policy "staff_mgmt insert audit" on public.admin_audit_log for insert to public with check (has_admin_permission(( SELECT auth.uid() AS uid), 'staff_management'::text));

-- TRUNCATE/TRIGGER/REFERENCES grants are left revoked on purpose: the app never used them.
commit;
