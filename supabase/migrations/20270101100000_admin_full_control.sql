-- Lets the admin area run the whole service: orders, deliveries, withdrawals,
-- points, direct messages and audiences. Every change goes through a function
-- that checks the caller and keeps the money columns consistent; the tables
-- themselves stay closed to direct writes.

create or replace function public._require_admin()
returns uuid language plpgsql stable security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not public.is_admin(auth.uid()) then
    raise exception 'admin only' using errcode = '42501';
  end if;
  return auth.uid();
end $function$;

-- Statuses an order never leaves by itself.
create or replace function public._order_is_closed(p_status text)
returns boolean language sql immutable set search_path to ''
as $function$ select p_status in ('completed', 'cancelled', 'rejected', 'expired') $function$;

-- Frees couriers from legs that nobody will make any more. A device that is
-- already with a courier keeps its leg, so it is not lost track of.
create or replace function public._cancel_open_delivery_tasks(p_order_id uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
declare t record;
begin
  for t in update public.delivery_tasks set status = 'cancelled'
           where order_id = p_order_id and status in ('available', 'accepted')
           returning id, courier_id loop
    perform public.create_notification(t.courier_id, 'أُلغيت مهمة التوصيل', 'Delivery task cancelled',
      'ألغت الإدارة مهمة توصيل كانت مسندة إليك.', 'An admin cancelled a delivery task assigned to you.', 'delivery', t.id);
  end loop;
end $function$;

-- ── Orders ──────────────────────────────────────────────────────────────────
create or replace function public.admin_set_order_status(p_order_id uuid, p_status text, p_reason text default null)
returns public.orders language plpgsql security definer set search_path to ''
as $function$
declare
  o public.orders%rowtype;
  v_reason text := nullif(trim(p_reason), '');
begin
  perform public._require_admin();
  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'order_not_found'; end if;
  if p_status is null or p_status not in ('accepted', 'picking_up', 'diagnosing', 'waiting_parts', 'repairing',
      'testing', 'delivering', 'completed', 'cancelled') then
    raise exception 'invalid_status';
  end if;
  if o.status = p_status then return o; end if;
  -- Completing issues the invoice, the commission and the points; a closed
  -- order is reopened only by giving it a technician again.
  if public._order_is_closed(o.status) then raise exception 'order_is_closed'; end if;
  if p_status = 'cancelled' then
    if v_reason is null then raise exception 'reason_required'; end if;
  elsif o.technician_id is null then
    raise exception 'technician_required';
  elsif p_status = 'completed' and not public._is_cash_order(o)
     and public.order_customer_total(o) - coalesce(o.amount_paid, 0) > 0.01 then
    raise exception 'payment_required';
  end if;

  update public.orders
    set status = p_status,
        rejection_reason = case when p_status = 'cancelled' then v_reason else rejection_reason end,
        updated_at = now()
    where id = p_order_id returning * into o;
  if v_reason is not null then
    update public.order_timeline set note = v_reason
      where id = (select t.id from public.order_timeline t
                  where t.order_id = p_order_id and t.status = p_status order by t.created_at desc limit 1);
  end if;

  if p_status in ('cancelled', 'completed') then
    update public.order_offers set status = 'expired', decided_at = now(), updated_at = now()
      where order_id = p_order_id and status = 'pending';
    perform public._cancel_open_delivery_tasks(p_order_id);
  end if;
  if o.technician_id is not null then
    perform public.create_notification(o.technician_id, 'غيّرت الإدارة حالة طلب', 'An admin changed an order',
      case when p_status = 'cancelled' then 'تم إلغاء الطلب. السبب: ' || v_reason else 'افتح الطلب لمعرفة حالته الجديدة.' end,
      case when p_status = 'cancelled' then 'The order was cancelled. Reason: ' || v_reason else 'Open the order to see its new status.' end,
      'order', o.id);
  end if;
  return o;
end $function$;

create or replace function public.admin_assign_technician(p_order_id uuid, p_technician_id uuid, p_price numeric default null)
returns public.orders language plpgsql security definer set search_path to ''
as $function$
declare
  o public.orders%rowtype;
  v_old_tech uuid;
  v_price numeric;
  v_restart boolean;
  v_mode text;
  v_due numeric;
  v_name text;
  v_phone text;
begin
  perform public._require_admin();
  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'order_not_found'; end if;
  if o.status = 'completed' then raise exception 'order_is_closed'; end if;
  if p_technician_id is null or not public.is_approved_technician(p_technician_id) then
    raise exception 'not_eligible_technician';
  end if;
  if p_technician_id = o.user_id then raise exception 'cannot_assign_own_order'; end if;

  v_old_tech := o.technician_id;
  v_restart := v_old_tech is null or public._order_is_closed(o.status) or o.status in ('pending', 'awaiting_payment');
  -- Who holds recorded cash is read from the order's technician, so moving the
  -- order would put that cash on the wrong account.
  if v_old_tech is distinct from p_technician_id and v_old_tech is not null and exists (
       select 1 from public.payments p where p.order_id = o.id and p.status = 'succeeded'
         and p.metadata ->> 'collected_by' is distinct from 'courier'
         and (lower(p.provider) in ('cod', 'cash') or p.metadata ->> 'recorded_by' = v_old_tech::text)) then
    raise exception 'technician_holds_cash';
  end if;

  v_price := round(coalesce(p_price, o.accepted_offer_amount), 2);
  if v_price is null or v_price <= 0 or v_price > 100000 then raise exception 'invalid_amount'; end if;
  o.accepted_offer_amount := v_price;
  o.discount_amount := case when o.discount_code is null then least(coalesce(o.discount_amount, 0), v_price)
                            else public._capped_discount(o.discount_code, o.discount_amount, v_price) end;
  if v_restart then o.delivery_fee := greatest(coalesce(o.delivery_fee, 0), public._min_delivery_fee(o)); end if;
  if public.order_customer_total(o) + 0.01 < coalesce(o.amount_paid, 0) then raise exception 'total_below_paid'; end if;
  select p.mode, p.due into v_mode, v_due from public.payment_upfront_due(public.order_customer_total(o)) p;

  update public.orders
    set technician_id = p_technician_id,
        status = case when v_restart then 'accepted' else status end,
        accepted_offer_amount = v_price,
        discount_amount = o.discount_amount,
        delivery_fee = o.delivery_fee,
        payment_mode = case when v_restart then v_mode else payment_mode end,
        upfront_amount_due = case when v_restart then v_due else upfront_amount_due end,
        payment_status = case when coalesce(amount_paid, 0) > 0
                                and amount_paid + 0.01 >= public.order_customer_total(o) then 'paid'
                              when coalesce(amount_paid, 0) > 0 then 'partially_paid' else 'unpaid' end,
        rejection_reason = null,
        updated_at = now()
    where id = o.id returning * into o;

  update public.order_offers
    set status = case when technician_id = p_technician_id then 'accepted' else 'expired' end,
        decided_at = now(), updated_at = now()
    where order_id = o.id and (status = 'pending' or (status = 'accepted' and technician_id <> p_technician_id));

  select u.name, coalesce(nullif(trim(u.phone), ''), o.technician_phone) into v_name, v_phone
    from public.users u where u.id = p_technician_id;
  if v_restart and coalesce(o.fulfillment_type, o.service_type) in ('pickup', 'pickup_delivery') then
    perform public._open_delivery_task(o, 'pickup');
  end if;
  update public.delivery_tasks set dropoff_contact_name = v_name, dropoff_contact_phone = v_phone
    where order_id = o.id and task_type = 'pickup' and status not in ('delivered', 'completed', 'cancelled');
  update public.delivery_tasks set pickup_contact_name = v_name, pickup_contact_phone = v_phone
    where order_id = o.id and task_type = 'return' and status in ('available', 'accepted');

  -- The orders trigger announces only a first assignment.
  if v_old_tech is not null then
    perform public.create_notification(p_technician_id, 'طلب جديد مُسند إليك', 'New job assigned to you',
      'أسندت إليك الإدارة طلبًا. افتحه لمعرفة التفاصيل.', 'An admin assigned an order to you. Open it for the details.', 'order', o.id);
    if v_old_tech <> p_technician_id then
      perform public.create_notification(v_old_tech, 'نُقل طلب إلى فني آخر', 'An order was moved',
        'نقلت الإدارة أحد طلباتك إلى فني آخر.', 'An admin moved one of your orders to another technician.', 'order', null);
      perform public.create_notification(o.user_id, 'تم تغيير الفني', 'Your technician changed',
        'أسندت الإدارة طلبك إلى فني آخر.', 'An admin moved your order to another technician.', 'order', o.id);
    end if;
  end if;
  return o;
end $function$;

-- p_changes holds only the fields being changed.
create or replace function public.admin_update_order(p_order_id uuid, p_changes jsonb)
returns public.orders language plpgsql security definer set search_path to ''
as $function$
declare
  o public.orders%rowtype;
  n public.orders%rowtype;
  v_before numeric;
  v_total numeric;
  v_key text;
  v_num numeric;
begin
  perform public._require_admin();
  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'order_not_found'; end if;
  n := o;
  if jsonb_typeof(p_changes) is distinct from 'object' then raise exception 'invalid_field'; end if;
  for v_key in select jsonb_object_keys(p_changes) loop
    if v_key in ('price', 'delivery_fee', 'discount_amount', 'spare_parts_cost') then
      v_num := round((p_changes ->> v_key)::numeric, 2);
      if v_num is null or v_num < 0 or v_num > 100000 then raise exception 'invalid_amount'; end if;
    elsif v_key not in ('address', 'customer_phone', 'scheduled_date', 'payment_method', 'estimated_repair') then
      raise exception 'invalid_field';
    end if;
    -- The invoice and the wallet were settled from the other fields.
    if public._order_is_closed(o.status) and v_key <> 'spare_parts_cost' then raise exception 'order_is_closed'; end if;
    case v_key
      when 'price' then
        if o.technician_id is null then raise exception 'technician_required'; end if;
        if v_num <= 0 then raise exception 'invalid_amount'; end if;
        n.accepted_offer_amount := v_num;
      when 'delivery_fee' then n.delivery_fee := v_num;
      when 'discount_amount' then n.discount_amount := v_num;
      when 'spare_parts_cost' then n.spare_parts_cost := v_num;
      when 'address' then n.address := nullif(trim(p_changes ->> v_key), '');
      when 'customer_phone' then n.customer_phone := nullif(trim(p_changes ->> v_key), '');
      when 'scheduled_date' then n.scheduled_date := (p_changes ->> v_key)::timestamptz;
      when 'estimated_repair' then n.estimated_repair := nullif(trim(p_changes ->> v_key), '');
      when 'payment_method' then
        if coalesce(o.amount_paid, 0) > 0 then raise exception 'payment method is locked'; end if;
        if not exists (select 1 from public.payment_methods m where m.code = p_changes ->> v_key) then
          raise exception 'invalid_field';
        end if;
        n.payment_method := p_changes ->> v_key;
    end case;
  end loop;
  if coalesce(n.discount_amount, 0) > coalesce(n.accepted_offer_amount, n.final_price, n.estimated_price, 0) then
    raise exception 'invalid_discount_amount';
  end if;
  v_before := public.order_customer_total(o);
  v_total := public.order_customer_total(n);
  if v_total is distinct from v_before then
    if v_total + 0.01 < coalesce(o.amount_paid, 0) then raise exception 'total_below_paid'; end if;
    if coalesce(o.amount_paid, 0) > 0 then
      n.payment_status := case when o.amount_paid + 0.01 >= v_total then 'paid' else 'partially_paid' end;
    elsif o.payment_mode is not null then
      select p.mode, p.due into n.payment_mode, n.upfront_amount_due from public.payment_upfront_due(v_total) p;
    end if;
  end if;

  update public.orders set
      accepted_offer_amount = n.accepted_offer_amount, delivery_fee = n.delivery_fee, discount_amount = n.discount_amount,
      spare_parts_cost = n.spare_parts_cost, address = n.address, customer_phone = n.customer_phone,
      scheduled_date = n.scheduled_date, estimated_repair = n.estimated_repair, payment_method = n.payment_method,
      payment_status = n.payment_status, payment_mode = n.payment_mode, upfront_amount_due = n.upfront_amount_due,
      updated_at = now()
    where id = o.id returning * into n;
  if n.address is distinct from o.address or n.customer_phone is distinct from o.customer_phone then
    update public.delivery_tasks set pickup_address = n.address, pickup_contact_phone = n.customer_phone
      where order_id = o.id and task_type = 'pickup' and status in ('available', 'accepted');
    update public.delivery_tasks set dropoff_address = n.address, dropoff_contact_phone = n.customer_phone
      where order_id = o.id and task_type = 'return' and status not in ('delivered', 'completed', 'cancelled');
  end if;
  if v_total is distinct from v_before then
    perform public.create_notification(o.user_id, 'تغيّر إجمالي طلبك', 'Your order total changed',
      'الإجمالي الجديد: ' || v_total || ' ريال.', 'New total: SAR ' || v_total || '.', 'order', o.id);
  end if;
  return n;
end $function$;

-- Records that the money of a cancelled order went back to the customer.
create or replace function public.admin_mark_order_refunded(p_order_id uuid)
returns public.orders language plpgsql security definer set search_path to ''
as $function$
declare o public.orders%rowtype;
begin
  perform public._require_admin();
  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'order_not_found'; end if;
  if o.status not in ('cancelled', 'rejected', 'expired') or coalesce(o.amount_paid, 0) <= 0 then
    raise exception 'nothing_to_refund';
  end if;
  update public.payments set status = 'refunded' where order_id = o.id and status = 'succeeded';
  update public.orders set amount_paid = 0, payment_status = 'refunded', updated_at = now()
    where id = o.id returning * into o;
  return o;
end $function$;

-- ── Deliveries ──────────────────────────────────────────────────────────────
create or replace function public._open_delivery_task(o public.orders, p_type text)
returns public.delivery_tasks language plpgsql security definer set search_path to ''
as $function$
declare
  t public.delivery_tasks%rowtype;
  v_customer text;
  v_tech text;
  v_phone text;
begin
  select name into v_customer from public.users where id = o.user_id;
  select u.name, coalesce(nullif(trim(u.phone), ''), o.technician_phone) into v_tech, v_phone
    from public.users u where u.id = o.technician_id;
  -- A cancelled leg is replaced; its chat and ratings stay with the order.
  update public.delivery_tasks
    set status = 'available', courier_id = null, courier_contact_phone = null, accepted_at = null, picked_up_at = null,
        delivered_at = null, completed_at = null, pickup_confirmed_at = null, delivery_confirmed_at = null
    where order_id = o.id and task_type = p_type and status = 'cancelled' returning * into t;
  if t.id is null then
    insert into public.delivery_tasks (order_id, task_type, status,
        pickup_address, pickup_latitude, pickup_longitude, pickup_contact_name, pickup_contact_phone,
        dropoff_address, dropoff_latitude, dropoff_longitude, dropoff_contact_name, dropoff_contact_phone)
      select o.id, p_type, 'available',
        case when p_type = 'pickup' then o.address end, case when p_type = 'pickup' then o.latitude end,
        case when p_type = 'pickup' then o.longitude end,
        case when p_type = 'pickup' then v_customer else v_tech end,
        case when p_type = 'pickup' then o.customer_phone else v_phone end,
        case when p_type = 'return' then o.address end, case when p_type = 'return' then o.latitude end,
        case when p_type = 'return' then o.longitude end,
        case when p_type = 'pickup' then v_tech else v_customer end,
        case when p_type = 'pickup' then v_phone else o.customer_phone end
      on conflict (order_id, task_type) do nothing returning * into t;
  end if;
  return t;
end $function$;

create or replace function public.admin_create_delivery_task(p_order_id uuid, p_type text)
returns public.delivery_tasks language plpgsql security definer set search_path to ''
as $function$
declare
  o public.orders%rowtype;
  t public.delivery_tasks%rowtype;
begin
  perform public._require_admin();
  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'order_not_found'; end if;
  if p_type is null or p_type not in ('pickup', 'return') then raise exception 'invalid_field'; end if;
  if o.technician_id is null then raise exception 'technician_required'; end if;
  if public._order_is_closed(o.status) then raise exception 'order_is_closed'; end if;
  t := public._open_delivery_task(o, p_type);
  if t.id is null then raise exception 'task_already_exists'; end if;
  return t;
end $function$;

create or replace function public.admin_manage_delivery_task(p_task_id uuid, p_action text, p_courier_id uuid default null)
returns public.delivery_tasks language plpgsql security definer set search_path to ''
as $function$
declare
  t public.delivery_tasks%rowtype;
  o public.orders%rowtype;
  v_old uuid;
  v_phone text;
begin
  perform public._require_admin();
  select * into t from public.delivery_tasks where id = p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;
  if t.status in ('completed', 'cancelled') then raise exception 'invalid_task_state'; end if;
  v_old := t.courier_id;

  if p_action = 'assign' then
    select * into o from public.orders where id = t.order_id;
    if p_courier_id is null or not exists (select 1 from public.couriers c where c.user_id = p_courier_id
        and c.verification_status = 'approved' and c.courier_status = 'active') then
      raise exception 'not_eligible_courier';
    end if;
    if p_courier_id in (o.user_id, o.technician_id) then raise exception 'cannot_deliver_own_order'; end if;
    if v_old is not distinct from p_courier_id then return t; end if;
    if t.status = 'delivered' then raise exception 'invalid_task_state'; end if;
    v_phone := public._phone_on_file(p_courier_id);
    update public.delivery_tasks
      set courier_id = p_courier_id, courier_contact_phone = v_phone,
          status = case when status = 'available' then 'accepted' else status end,
          accepted_at = coalesce(accepted_at, now())
      where id = t.id returning * into t;
    perform public.create_notification(p_courier_id, 'مهمة توصيل مُسندة إليك', 'A delivery was assigned to you',
      'أسندت إليك الإدارة مهمة توصيل.', 'An admin assigned a delivery task to you.', 'delivery', t.id);
  elsif p_action = 'release' then
    if t.status <> 'accepted' then raise exception 'invalid_task_state'; end if;
    update public.delivery_tasks set status = 'available', courier_id = null, courier_contact_phone = null, accepted_at = null
      where id = t.id returning * into t;
  elsif p_action = 'cancel' then
    update public.delivery_tasks set status = 'cancelled' where id = t.id returning * into t;
  elsif p_action = 'complete' then
    if t.courier_id is null then raise exception 'invalid_task_state'; end if;
    update public.delivery_tasks
      set status = 'completed', picked_up_at = coalesce(picked_up_at, now()),
          delivered_at = coalesce(delivered_at, now()), completed_at = now()
      where id = t.id returning * into t;
  else
    raise exception 'invalid_transition';
  end if;
  if v_old is not null and p_action <> 'complete' then
    perform public.create_notification(v_old, 'تغيّرت مهمة توصيل', 'A delivery task changed',
      'لم تعد مهمة التوصيل مسندة إليك بقرار من الإدارة.', 'An admin took a delivery task off your list.', 'delivery', t.id);
  end if;
  return t;
end $function$;

-- ── Money ───────────────────────────────────────────────────────────────────
-- 'paid' records a transfer that was already made; it moves no money itself.
create or replace function public.admin_decide_withdrawal(p_id uuid, p_status text, p_note text default null)
returns public.technician_withdrawals language plpgsql security definer set search_path to ''
as $function$
declare
  w public.technician_withdrawals%rowtype;
  v_balance numeric;
  v_note text := nullif(trim(p_note), '');
begin
  perform public._require_admin();
  select * into w from public.technician_withdrawals where id = p_id for update;
  if not found then raise exception 'withdrawal_not_found'; end if;
  if p_status is null or not ((w.status = 'pending' and p_status in ('approved', 'paid', 'rejected'))
          or (w.status = 'approved' and p_status in ('paid', 'rejected'))) then
    raise exception 'invalid_transition';
  end if;
  if p_status = 'rejected' and v_note is null then raise exception 'reason_required'; end if;
  if p_status <> 'rejected' then
    perform pg_advisory_xact_lock(hashtextextended('withdrawal:' || w.technician_id::text, 0));
    select coalesce(sum(amount), 0) into v_balance from public.technician_wallet_entries where technician_id = w.technician_id;
    if w.amount > v_balance then raise exception 'insufficient_balance'; end if;
  end if;
  update public.technician_withdrawals set status = p_status, notes = coalesce(v_note, notes), updated_at = now()
    where id = w.id returning * into w;
  if p_status = 'paid' then
    insert into public.technician_wallet_entries (technician_id, amount, kind, description)
    values (w.technician_id, -w.amount, 'withdrawal', coalesce(v_note, 'سحب رصيد'));
  end if;
  perform public.create_notification(w.technician_id, 'تحديث على طلب السحب', 'Withdrawal update',
    case p_status when 'approved' then 'تمت الموافقة على سحب ' || w.amount || ' ريال، وسيُحوَّل قريبًا.'
      when 'paid' then 'تم تحويل ' || w.amount || ' ريال إليك.'
      else 'لم تتم الموافقة على السحب. السبب: ' || v_note end,
    case p_status when 'approved' then 'Your withdrawal of SAR ' || w.amount || ' was approved.'
      when 'paid' then 'SAR ' || w.amount || ' was transferred to you.'
      else 'Your withdrawal was declined. Reason: ' || v_note end, 'general', null);
  return w;
end $function$;

-- Changing the status alone would leave the wallet balance untouched.
drop policy if exists "Admins approve withdrawals" on public.technician_withdrawals;

create or replace function public.admin_adjust_technician_wallet(p_technician_id uuid, p_amount numeric, p_reason text)
returns numeric language plpgsql security definer set search_path to ''
as $function$
declare v_balance numeric;
begin
  perform public._require_admin();
  if p_amount is null or p_amount = 0 or abs(p_amount) > 100000 then raise exception 'invalid_amount'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'reason_required'; end if;
  if not exists (select 1 from public.technicians t where t.user_id = p_technician_id) then
    raise exception 'not_eligible_technician';
  end if;
  insert into public.technician_wallet_entries (technician_id, amount, kind, description)
  values (p_technician_id, round(p_amount, 2), 'adjustment', trim(p_reason));
  select sum(amount) into v_balance from public.technician_wallet_entries where technician_id = p_technician_id;
  return v_balance;
end $function$;

create or replace function public.admin_adjust_points(p_user_id uuid, p_points integer, p_reason text)
returns integer language plpgsql security definer set search_path to ''
as $function$
declare v_balance integer;
begin
  perform public._require_admin();
  if p_points is null or p_points = 0 or abs(p_points) > 100000 then raise exception 'invalid_amount'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'reason_required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('points:' || p_user_id::text, 0));
  select coalesce(sum(case when type = 'earn' then points else -points end), 0) into v_balance
    from public.loyalty_transactions where user_id = p_user_id;
  if v_balance + p_points < 0 then raise exception 'insufficient_balance'; end if;
  insert into public.loyalty_transactions (user_id, type, points, reason)
  values (p_user_id, case when p_points > 0 then 'earn' else 'redeem' end, abs(p_points), trim(p_reason));
  return v_balance + p_points;
end $function$;

-- ── Messages ────────────────────────────────────────────────────────────────
create or replace function public.admin_notify_user(p_user_id uuid, p_title text, p_body text)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_admin uuid := public._require_admin();
begin
  if nullif(trim(p_title), '') is null or nullif(trim(p_body), '') is null
     or length(p_title) > 120 or length(p_body) > 1000 then
    raise exception 'empty_message';
  end if;
  if not exists (select 1 from public.users where id = p_user_id) then raise exception 'user_not_found'; end if;
  perform public.create_notification(p_user_id, trim(p_title), trim(p_title), trim(p_body), trim(p_body), 'general', null);
  insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
  values (v_admin, 'user.notify', 'user', p_user_id::text, jsonb_build_object('label', trim(p_title)));
end $function$;

-- Who an announcement reaches. users.role is only the last portal a person
-- opened, so technicians and couriers are taken from their own records.
create or replace function public.audience_user_ids(p_audience text)
returns table (id uuid, push_token text)
language sql stable security definer set search_path to ''
as $function$
  select u.id, u.push_token from public.users u
  where u.deleted_at is null and u.account_status = 'active' and case p_audience
    when 'all' then true
    when 'customers' then coalesce(u.role, 'customer') = 'customer'
      or exists (select 1 from public.orders o where o.user_id = u.id)
    when 'technicians' then exists (select 1 from public.technicians t where t.user_id = u.id and t.deleted_at is null
      and t.verification_status = 'approved' and t.technician_status <> 'excluded')
    when 'couriers' then exists (select 1 from public.couriers c where c.user_id = u.id
      and c.verification_status = 'approved' and c.courier_status <> 'excluded')
    else false end;
$function$;

alter table public.broadcasts drop constraint if exists broadcasts_audience_check;
alter table public.broadcasts add constraint broadcasts_audience_check
  check (audience in ('all', 'customers', 'technicians', 'couriers'));
alter table public.scheduled_notifications drop constraint if exists scheduled_notifications_audience_check;
alter table public.scheduled_notifications add constraint scheduled_notifications_audience_check
  check (audience in ('all', 'customers', 'technicians', 'couriers'));

-- The scheduled sender keeps its body; only its audience test changes.
do $$
declare
  v_def text := pg_get_functiondef('public.process_due_scheduled_notifications()'::regprocedure);
  v_new text;
begin
  v_new := regexp_replace(v_def,
    'r\.audience = ''all''\s+or \(r\.audience = ''customers'' and \(u\.role = ''customer'' or u\.role is null\)\)\s+or \(r\.audience = ''technicians'' and u\.role = ''technician''\)',
    'u.id in (select a.id from public.audience_user_ids(r.audience) a)', 'g');
  if v_new = v_def and v_def not like '%audience_user_ids%' then
    raise exception 'process_due_scheduled_notifications has an unexpected body';
  end if;
  execute v_new;
end $$;

-- Customers were told "your order is now: expired" in English.
create or replace function public.notify_order_changes()
returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_device text;
  v_ar text;
  v_en text;
begin
  v_device := trim(coalesce(NEW.device_brand, '') || ' ' || coalesce(NEW.device_model, ''));

  if (OLD.technician_id is null and NEW.technician_id is not null) then
    perform public.create_notification(
      NEW.user_id,
      'تم تعيين فني لطلبك',
      'A technician was assigned',
      'تم تعيين فني للعمل على طلبك (' || v_device || ').',
      'A technician has been assigned to your order (' || v_device || ').',
      'order', NEW.id);
    perform public.create_notification(
      NEW.technician_id,
      'طلب جديد مُسند إليك',
      'New job assigned to you',
      'تم إسناد طلب جديد إليك (' || v_device || ').',
      'A new job has been assigned to you (' || v_device || ').',
      'order', NEW.id);
  elsif (NEW.status is distinct from OLD.status) then
    case NEW.status
      when 'pending'          then v_ar := 'قيد الانتظار';            v_en := 'Pending';
      when 'confirmed'        then v_ar := 'مؤكد';                    v_en := 'Confirmed';
      when 'accepted'         then v_ar := 'مقبول';                   v_en := 'Accepted';
      when 'picking_up'       then v_ar := 'جاري الاستلام';           v_en := 'Picking up';
      when 'diagnosing'       then v_ar := 'جاري الفحص';              v_en := 'Diagnosing';
      when 'quoted'           then v_ar := 'تم إرسال عرض السعر';      v_en := 'Quote sent';
      when 'awaiting_payment' then v_ar := 'بانتظار الدفع';           v_en := 'Awaiting payment';
      when 'waiting_parts'    then v_ar := 'بانتظار قطع الغيار';      v_en := 'Waiting for parts';
      when 'repairing'        then v_ar := 'جاري الإصلاح';            v_en := 'Repairing';
      when 'testing'          then v_ar := 'جاري الاختبار';           v_en := 'Testing';
      when 'delivering'       then v_ar := 'جاري التوصيل';            v_en := 'Out for delivery';
      when 'completed'        then v_ar := 'مكتمل';                   v_en := 'Completed';
      when 'cancelled'        then v_ar := 'ملغي';                    v_en := 'Cancelled';
      when 'rejected'         then v_ar := 'تعذّر الإصلاح';            v_en := 'Declined by the technician';
      when 'expired'          then v_ar := 'انتهت مدة استقبال العروض'; v_en := 'Closed, no offer was accepted in time';
      else v_ar := NEW.status; v_en := NEW.status;
    end case;
    perform public.create_notification(
      NEW.user_id,
      'تحديث على طلبك',
      'Order status updated',
      'حالة طلبك الآن: ' || v_ar,
      'Your order is now: ' || v_en,
      'order', NEW.id);
  end if;

  return NEW;
end;
$function$;

-- ── What admins may read, and their private notes ───────────────────────────
create table if not exists public.order_admin_notes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  author_id uuid default auth.uid() references public.users(id) on delete set null,
  body text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists order_admin_notes_order_idx on public.order_admin_notes (order_id, created_at);
create index if not exists order_admin_notes_author_idx on public.order_admin_notes (author_id);
alter table public.order_admin_notes enable row level security;
revoke all on public.order_admin_notes from anon, authenticated;
grant select, insert, delete on public.order_admin_notes to authenticated;
drop policy if exists "Admins read order notes" on public.order_admin_notes;
create policy "Admins read order notes" on public.order_admin_notes for select to authenticated
  using (public.is_admin((select auth.uid())));
drop policy if exists "Admins write order notes" on public.order_admin_notes;
create policy "Admins write order notes" on public.order_admin_notes for insert to authenticated
  with check (public.is_admin((select auth.uid())) and author_id = (select auth.uid()));
drop policy if exists "Admins delete own order notes" on public.order_admin_notes;
create policy "Admins delete own order notes" on public.order_admin_notes for delete to authenticated
  using (public.is_admin((select auth.uid())) and author_id = (select auth.uid()));

do $$
declare t text;
begin
  foreach t in array array['messages', 'payments', 'loyalty_transactions'] loop
    execute format('drop policy if exists "Admins read all" on public.%I', t);
    execute format('create policy "Admins read all" on public.%I for select to authenticated
      using (public.is_admin((select auth.uid())))', t);
  end loop;
end $$;

-- ── Change log for the new controls ─────────────────────────────────────────
do $$
declare t record;
begin
  for t in select * from (values
    ('orders',               'update',                     array['id', 'order_number', 'status', 'technician_id', 'accepted_offer_amount', 'delivery_fee', 'discount_amount', 'spare_parts_cost', 'payment_method', 'payment_status', 'amount_paid', 'scheduled_date']),
    ('delivery_tasks',       'insert or update',           array['id', 'task_type', 'status', 'courier_id']),
    ('loyalty_transactions', 'insert',                     array['user_id', 'reason', 'type', 'points']),
    ('request_faqs',         'insert or update or delete', array['id', 'q_ar', 'a_ar', 'enabled']),
    ('request_device_types', 'insert or update or delete', array['id', 'name_ar', 'name_ar', 'enabled', 'sort_order'])
  ) as v(tbl, events, args) loop
    execute format('drop trigger if exists log_admin_change_trg on public.%I', t.tbl);
    execute format('create trigger log_admin_change_trg after %s on public.%I
         for each row execute function public.log_admin_change(%s)',
      t.events, t.tbl, (select string_agg(quote_literal(a), ', ') from unnest(t.args) a));
  end loop;
end $$;

-- Nothing here is callable without signing in, and the helpers not at all.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
      'admin_set_order_status', 'admin_assign_technician', 'admin_update_order', 'admin_mark_order_refunded',
      'admin_create_delivery_task', 'admin_manage_delivery_task', 'admin_decide_withdrawal',
      'admin_adjust_technician_wallet', 'admin_adjust_points', 'admin_notify_user') loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
      '_require_admin', '_order_is_closed', '_cancel_open_delivery_tasks', '_open_delivery_task', 'audience_user_ids') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
