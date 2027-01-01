-- Authorization hardening (Dec 2026 review).
--
-- The guard triggers below are SECURITY INVOKER on purpose: inside a SECURITY
-- DEFINER RPC `current_user` is the function owner, while a direct PostgREST
-- write runs as `authenticated`/`anon`. That lets trusted RPCs (which do their
-- own checks) through and restricts only direct client writes.

-- ── Helpers ────────────────────────────────────────────────────────────────
create or replace function public.is_approved_technician(uid uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.technicians t
    where t.user_id = uid
      and t.verification_status in ('approved', 'verified')
      and coalesce(t.technician_status, 'active') not in ('suspended', 'excluded')
      and t.deleted_at is null
  );
$$;
revoke all on function public.is_approved_technician(uuid) from public, anon;
grant execute on function public.is_approved_technician(uuid) to authenticated, service_role;


-- ── 1. Technicians: no self-approval ───────────────────────────────────────
create or replace function public.guard_technician_privileged_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') or public.is_admin(auth.uid()) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.verification_status is distinct from 'pending' then
      new.verification_status := 'submitted';
    end if;
    new.technician_status := 'active';
    new.rating := 0;
    new.total_jobs := 0;
    new.is_mobile := false;
    new.verified_at := null;
    new.verification_notes := null;
    new.admin_notes := null;
    new.status_updated_at := null;
    new.approval_email_sent_at := null;
    return new;
  end if;

  if new.verification_status is distinct from old.verification_status
     and new.verification_status <> 'submitted' then
    raise exception 'not_allowed_verification_change' using errcode = '42501';
  end if;
  -- A resubmission may clear the reviewer's note, never write one.
  if new.verification_notes is not null then
    new.verification_notes := old.verification_notes;
  end if;
  new.user_id := old.user_id;
  new.technician_status := old.technician_status;
  new.rating := old.rating;
  new.total_jobs := old.total_jobs;
  new.is_mobile := old.is_mobile;
  new.verified_at := old.verified_at;
  new.admin_notes := old.admin_notes;
  new.status_updated_at := old.status_updated_at;
  new.approval_email_sent_at := old.approval_email_sent_at;
  return new;
end;
$$;

drop trigger if exists guard_technician_privileged_columns_trg on public.technicians;
create trigger guard_technician_privileged_columns_trg
  before insert or update on public.technicians
  for each row execute function public.guard_technician_privileged_columns();

-- The app cannot change users.role itself, so approval does it here.
create or replace function public.sync_role_on_technician_approval()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  update public.users set role = 'technician'
    where id = new.user_id and role = 'customer';
  return new;
end;
$$;
revoke all on function public.sync_role_on_technician_approval() from public, anon, authenticated;

drop trigger if exists sync_role_on_technician_approval_trg on public.technicians;
create trigger sync_role_on_technician_approval_trg
  after update on public.technicians
  for each row
  when (new.verification_status = 'approved' and old.verification_status is distinct from 'approved')
  execute function public.sync_role_on_technician_approval();

-- ── 2. Technicians: national ID / IBAN / documents are not public ──────────
drop policy if exists technicians_select_merged on public.technicians;
create policy technicians_select_merged on public.technicians
  for select to authenticated
  using ((select auth.uid()) = user_id or public.is_admin((select auth.uid())));

-- Safe display fields for other users. NULL ids = the available directory.
create or replace function public.get_technician_cards(p_user_ids uuid[] default null)
returns table (
  user_id uuid, full_name text, avatar_url text, specialization text[],
  rating numeric, total_jobs integer, available boolean, city text
)
language sql stable security definer
set search_path = ''
as $$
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
$$;
revoke all on function public.get_technician_cards(uuid[]) from public, anon;
grant execute on function public.get_technician_cards(uuid[]) to authenticated, service_role;

-- The customer calls the assigned technician through the order row itself.
create or replace function public.orders_fill_technician_phone()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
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
$$;
revoke all on function public.orders_fill_technician_phone() from public, anon, authenticated;

drop trigger if exists orders_fill_technician_phone_trg on public.orders;
create trigger orders_fill_technician_phone_trg
  before update on public.orders
  for each row
  when (new.technician_id is distinct from old.technician_id)
  execute function public.orders_fill_technician_phone();

update public.orders o
  set technician_phone = t.phone
  from public.technicians t
  where t.user_id = o.technician_id
    and nullif(trim(coalesce(o.technician_phone, '')), '') is null
    and nullif(trim(t.phone), '') is not null;

-- ── 3. Open requests (phone, address, coordinates) → approved techs only ───
drop policy if exists orders_select_merged on public.orders;
create policy orders_select_merged on public.orders
  for select to authenticated
  using (
    (select auth.uid()) = user_id
    or (select auth.uid()) = technician_id
    or public.is_admin((select auth.uid()))
    or public.courier_assigned_to_order(id)
    or (status = 'pending' and technician_id is null
        and public.is_approved_technician((select auth.uid())))
  );

drop policy if exists users_select_merged on public.users;
create policy users_select_merged on public.users
  for select to authenticated
  using (
    public.is_admin((select auth.uid()))
    or (select auth.uid()) = id
    or exists (
      select 1 from public.orders o
      where o.user_id = users.id
        and (o.technician_id = (select auth.uid())
             or (o.technician_id is null and o.status = 'pending'
                 and public.is_approved_technician((select auth.uid()))))
    )
  );

-- ── 4. Orders: guard direct client writes ──────────────────────────────────
create or replace function public.orders_guard_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') or public.is_admin(auth.uid()) then
    return new;
  end if;

  if coalesce(new.estimated_price, 0) < 0
     or coalesce(new.delivery_fee, 0) < 0
     or coalesce(new.discount_amount, 0) < 0
     or exists (
       select 1 from jsonb_array_elements(
         coalesce(new.accessories, '[]'::jsonb) || coalesce(new.protection_addons, '[]'::jsonb)) i
       where coalesce((i->>'price')::numeric, 0) < 0
     ) then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  new.status := 'pending';
  new.technician_id := null;
  new.technician_phone := null;
  new.final_price := null;
  new.quoted_at := null;
  new.quote_notes := null;
  new.accepted_offer_amount := null;
  new.payment_mode := null;
  new.upfront_amount_due := null;
  new.amount_paid := 0;
  new.amount_paid_at := null;
  new.payment_status := 'unpaid';
  new.payment_reference := null;
  new.commitment_paid_at := null;
  new.spare_parts_cost := 0;
  new.technician_notes := null;
  new.estimated_repair := null;
  new.before_photos := '{}';
  new.after_photos := '{}';
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists orders_guard_insert_trg on public.orders;
create trigger orders_guard_insert_trg
  before insert on public.orders
  for each row execute function public.orders_guard_insert();

-- Discounts were computed by the client only. SECURITY DEFINER so usage counts
-- cover every order, not just the rows the caller can read.
create or replace function public.orders_validate_discount()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  c public.discount_codes%rowtype;
  v_base numeric;
  v_max numeric;
begin
  if auth.uid() is null or public.is_admin(auth.uid()) then
    return new;
  end if;
  if coalesce(new.discount_amount, 0) = 0 then
    new.discount_amount := 0;
    return new;
  end if;

  select * into c from public.discount_codes
    where upper(code) = upper(trim(coalesce(new.discount_code, '')))
      and is_active
      and (starts_at is null or starts_at <= now())
      and (expires_at is null or expires_at > now())
    for update;
  if not found then
    raise exception 'invalid_discount_code' using errcode = '22023';
  end if;
  if c.usage_limit is not null and greatest(c.used_count, (
       select count(*) from public.orders o
       where upper(o.discount_code) = upper(c.code)
         and o.status not in ('cancelled', 'rejected', 'expired'))) >= c.usage_limit then
    raise exception 'discount_usage_limit' using errcode = '22023';
  end if;
  if coalesce(c.per_user_limit, 0) > 0 and (
       select count(*) from public.orders o
       where o.user_id = new.user_id
         and upper(o.discount_code) = upper(c.code)
         and o.status not in ('cancelled', 'rejected', 'expired')) >= c.per_user_limit then
    raise exception 'discount_per_user_limit' using errcode = '22023';
  end if;

  -- estimated_price is stored after the discount, so add it back.
  v_base := coalesce(new.estimated_price, 0) + new.discount_amount;
  if v_base + 1 < coalesce(c.min_order_total, 0) then
    raise exception 'discount_min_order' using errcode = '22023';
  end if;
  v_max := case when c.discount_type = 'percent'
    then least(v_base * c.discount_value / 100.0,
               coalesce(nullif(c.max_discount, 0), 'infinity'::numeric))
    else c.discount_value end;
  if new.discount_amount > v_max + 1 then
    raise exception 'invalid_discount_amount' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.orders_validate_discount() from public, anon, authenticated;

drop trigger if exists orders_validate_discount_trg on public.orders;
create trigger orders_validate_discount_trg
  before insert on public.orders
  for each row execute function public.orders_validate_discount();

create or replace function public.orders_guard_financial()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_is_tech boolean;
  v_allowed text[];
  v_blocked text;
begin
  if current_user not in ('authenticated', 'anon') or public.is_admin(v_uid) then
    return new;
  end if;

  v_is_tech := old.technician_id is not null and v_uid = old.technician_id;

  -- Older app builds stamp this although nothing was charged; ignore it.
  new.commitment_paid_at := old.commitment_paid_at;

  if v_is_tech then
    v_allowed := array['status', 'final_price', 'estimated_repair', 'spare_parts_cost',
      'technician_notes', 'technician_phone', 'before_photos', 'after_photos',
      'rejection_reason', 'updated_at'];
  else
    v_allowed := array['status', 'payment_method', 'payment_status', 'accessories',
      'protection_addons', 'delivery_region', 'delivery_area', 'delivery_fee',
      'loyalty_points_earned', 'commitment_fee', 'address', 'location', 'latitude',
      'longitude', 'customer_phone', 'scheduled_date', 'notes', 'media_urls', 'updated_at'];
  end if;

  select n.key into v_blocked
    from jsonb_each(to_jsonb(new)) n
    where n.value is distinct from (to_jsonb(old) -> n.key)
      and n.key <> all (v_allowed)
    limit 1;
  if v_blocked is not null then
    raise exception 'forbidden: % cannot be changed here', v_blocked using errcode = '42501';
  end if;

  if v_is_tech then
    if new.status is distinct from old.status and (
         old.status in ('pending', 'awaiting_payment', 'completed', 'cancelled', 'rejected', 'expired')
         or new.status in ('pending', 'awaiting_payment', 'accepted', 'expired')) then
      raise exception 'forbidden: status change % to %', old.status, new.status using errcode = '42501';
    end if;
    return new;
  end if;

  -- Customer from here on.
  if new.payment_status is distinct from old.payment_status
     and (new.payment_status is distinct from 'unpaid' or coalesce(old.amount_paid, 0) > 0) then
    raise exception 'forbidden: payment_status is set by the server' using errcode = '42501';
  end if;

  if new.delivery_fee is distinct from old.delivery_fee
     and (old.delivery_fee is not null or old.status <> 'pending' or coalesce(new.delivery_fee, 0) < 0) then
    raise exception 'forbidden: delivery_fee is already set' using errcode = '42501';
  end if;

  if new.accessories is distinct from old.accessories
     or new.protection_addons is distinct from old.protection_addons then
    if old.status not in ('pending', 'awaiting_payment')
       or exists (select 1 from jsonb_array_elements(coalesce(new.accessories, '[]'::jsonb)) n
                  where not exists (select 1 from jsonb_array_elements(coalesce(old.accessories, '[]'::jsonb)) o
                                    where o.value = n.value))
       or exists (select 1 from jsonb_array_elements(coalesce(new.protection_addons, '[]'::jsonb)) n
                  where not exists (select 1 from jsonb_array_elements(coalesce(old.protection_addons, '[]'::jsonb)) o
                                    where o.value = n.value)) then
      raise exception 'forbidden: add-ons can only be removed before confirmation' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'cancelled' and old.status in ('pending', 'awaiting_payment') then
      return new;
    end if;
    if new.status = 'accepted' and old.status = 'awaiting_payment' then
      -- No card gateway exists yet: only cash, or money the server recorded.
      if new.payment_method = 'cod'
         or (coalesce(old.amount_paid, 0) > 0
             and coalesce(old.amount_paid, 0) + 0.01 >= coalesce(old.upfront_amount_due, 0)) then
        return new;
      end if;
      raise exception 'payment_required' using errcode = '42501';
    end if;
    raise exception 'forbidden: status change % to %', old.status, new.status using errcode = '42501';
  end if;
  return new;
end;
$$;

update public.payment_methods set is_coming_soon = true where code <> 'cod';

-- ── 5. Payments: only the technician or an admin records cash ──────────────
create or replace function public.record_order_payment(
  p_order_id uuid, p_amount numeric, p_method text default 'cash', p_note text default null
) returns public.orders
language plpgsql security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_total numeric;
  v_new_paid numeric;
begin
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then
    raise exception 'invalid_amount';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if auth.uid() is null
     or (auth.uid() is distinct from v_order.technician_id
         and not public.is_admin(auth.uid())) then
    raise exception 'not_order_technician' using errcode = '42501';
  end if;
  if v_order.status in ('pending', 'awaiting_payment', 'cancelled', 'rejected', 'expired') then
    raise exception 'order_not_payable';
  end if;

  v_total := public.order_customer_total(v_order);
  v_new_paid := round(coalesce(v_order.amount_paid, 0) + p_amount, 2);
  if v_new_paid > v_total + 0.01 then
    raise exception 'amount_exceeds_total';
  end if;

  insert into public.payments (order_id, user_id, provider, amount, currency, status, metadata)
  values (
    p_order_id, v_order.user_id, coalesce(nullif(trim(p_method), ''), 'cash'),
    round(p_amount, 2), 'SAR', 'succeeded',
    jsonb_build_object('recorded_by', auth.uid(), 'note', p_note)
  );

  update public.orders
    set amount_paid = v_new_paid,
        amount_paid_at = now(),
        payment_status = case when v_new_paid + 0.01 >= v_total then 'paid' else 'partially_paid' end,
        updated_at = now()
    where id = p_order_id
    returning * into v_order;
  return v_order;
end;
$$;

-- ── 6. Customer wallet: clients cannot create money ────────────────────────
create or replace function public.wallet_add_transaction(
  p_type text, p_amount numeric, p_description text default null, p_order_id uuid default null
) returns numeric
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_wallet uuid;
  v_balance numeric;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  if p_type = 'credit' then
    raise exception 'wallet credits are server-only' using errcode = '42501';
  end if;
  if p_type is distinct from 'debit' then
    raise exception 'invalid transaction type';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be positive';
  end if;

  insert into public.wallets (user_id) values (v_user) on conflict (user_id) do nothing;
  select id, balance into v_wallet, v_balance
    from public.wallets where user_id = v_user for update;
  if v_balance < p_amount then
    raise exception 'insufficient wallet balance';
  end if;

  insert into public.wallet_transactions (wallet_id, type, amount, description, order_id)
  values (v_wallet, 'debit', p_amount, p_description, p_order_id);
  update public.wallets set balance = balance - p_amount, updated_at = now()
    where id = v_wallet returning balance into v_balance;
  return v_balance;
end;
$$;

drop policy if exists "Technicians request own withdrawals" on public.technician_withdrawals;
create policy "Technicians request own withdrawals" on public.technician_withdrawals
  for insert to authenticated
  with check (technician_id = (select auth.uid()) and status = 'pending');

-- ── 7. Users: verified badge and admin flags are server-set ────────────────
create or replace function public.users_guard_role_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') or public.is_admin(auth.uid()) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.is_admin then
      raise exception 'forbidden: cannot modify is_admin' using errcode = '42501';
    end if;
    new.account_status := 'active';
    new.admin_notes := null;
    new.is_verified := false;
    new.verified_at := null;
    return new;
  end if;

  if new.is_admin is distinct from old.is_admin then
    raise exception 'forbidden: cannot modify is_admin' using errcode = '42501';
  end if;
  if new.role is distinct from old.role then
    raise exception 'forbidden: cannot modify role' using errcode = '42501';
  end if;
  if new.account_status is distinct from old.account_status then
    raise exception 'forbidden: cannot modify account_status' using errcode = '42501';
  end if;
  if new.admin_notes is distinct from old.admin_notes then
    raise exception 'forbidden: cannot modify admin_notes' using errcode = '42501';
  end if;
  if new.is_verified is distinct from old.is_verified
     or new.verified_at is distinct from old.verified_at then
    raise exception 'forbidden: cannot modify verification' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists users_guard_role_columns_trg on public.users;
create trigger users_guard_role_columns_trg
  before insert or update on public.users
  for each row execute function public.users_guard_role_columns();

drop policy if exists user_verifications_insert_own on public.user_verifications;
create policy user_verifications_insert_own on public.user_verifications
  for insert to authenticated
  with check ((select auth.uid()) = user_id and status = 'pending' and reviewed_by is null);

-- ── 8. Loyalty: points are earned on completion, not claimed by the client ─
drop policy if exists "Users insert own loyalty" on public.loyalty_transactions;
create policy "Users insert own loyalty" on public.loyalty_transactions
  for insert to authenticated
  with check ((select auth.uid()) = user_id and type = 'redeem' and points > 0);

create or replace function public.award_loyalty_on_completion()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_enabled boolean;
  v_rate numeric;
  v_points integer;
begin
  select (value #>> '{}')::boolean into v_enabled
    from public.platform_settings where key = 'loyalty_enabled';
  if not coalesce(v_enabled, false) then
    return new;
  end if;
  select (value #>> '{}')::numeric into v_rate
    from public.platform_settings where key = 'loyalty_points_per_sar';
  v_points := floor(public.order_customer_total(new) * coalesce(v_rate, 1));
  if v_points > 0 then
    insert into public.loyalty_transactions (user_id, type, points, reason)
    values (new.user_id, 'earn', v_points,
            trim(coalesce(new.device_brand, '') || ' ' || coalesce(new.device_model, '')));
  end if;
  return new;
end;
$$;
revoke all on function public.award_loyalty_on_completion() from public, anon, authenticated;

drop trigger if exists award_loyalty_on_completion_trg on public.orders;
create trigger award_loyalty_on_completion_trg
  after update on public.orders
  for each row
  when (new.status = 'completed' and old.status is distinct from 'completed')
  execute function public.award_loyalty_on_completion();

-- ── 9. Technician earnings: accepted offer, commission deducted once ───────
-- The balance view sums every entry, so the earning row must be the gross
-- price; it used to be net AND followed by a negative commission row.
create or replace function public.fn_auto_credit_technician()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_rate numeric;
  v_price numeric;
  v_commission numeric;
begin
  if new.status <> 'completed' or old.status = 'completed' or new.technician_id is null then
    return new;
  end if;

  v_price := coalesce(new.accepted_offer_amount, new.final_price, new.estimated_price);
  if v_price is null or v_price <= 0 then
    return new;
  end if;
  if exists (select 1 from public.technician_wallet_entries
             where order_id = new.id and kind = 'job_earning') then
    return new;
  end if;

  select (value #>> '{}')::numeric into v_rate
    from public.platform_settings where key = 'platform_commission_rate';
  v_rate := coalesce(v_rate, 0.20);
  v_commission := round(v_price * v_rate, 2);

  insert into public.technician_wallet_entries (technician_id, order_id, amount, kind, description)
  values
    (new.technician_id, new.id, round(v_price, 2), 'job_earning',
     'إيراد طلب #' || left(new.id::text, 8) || ' — السعر: ' || v_price || ' ريال'),
    (new.technician_id, new.id, -v_commission, 'platform_commission',
     'عمولة المنصة ' || round(v_rate * 100)::int || '% — طلب #' || left(new.id::text, 8));
  return new;
end;
$$;

-- ── 10. Invoices: bill what the customer actually pays ─────────────────────
create or replace function public._build_invoice_for_order(p_order_id uuid)
returns uuid
language plpgsql security definer
set search_path = 'public'
as $$
declare
  o public.orders%rowtype;
  v_id uuid;
  v_cust record;
  v_tech_name text;
  v_tech_phone text;
  v_gross numeric;
  v_net numeric;
  v_vat_amt numeric;
  v_vat_rate numeric;
  v_incl boolean;
  v_lines jsonb;
  v_company text;
  v_vatnum text;
  v_crnum text;
  v_addr text;
  v_footer text;
  v_device text;
  v_repair numeric;
  v_discount numeric;
begin
  select * into o from public.orders where id = p_order_id;
  if not found then return null; end if;
  select id into v_id from public.invoices where order_id = p_order_id;
  if v_id is not null then return v_id; end if;

  select (value #>> '{}') into v_company from public.platform_settings where key = 'invoice_company_name';
  select (value #>> '{}') into v_vatnum from public.platform_settings where key = 'invoice_vat_number';
  select (value #>> '{}') into v_crnum from public.platform_settings where key = 'invoice_cr_number';
  select (value #>> '{}') into v_addr from public.platform_settings where key = 'invoice_address';
  select (value #>> '{}') into v_footer from public.platform_settings where key = 'invoice_footer';
  select (value #>> '{}')::numeric into v_vat_rate from public.platform_settings where key = 'invoice_vat_rate';
  select (value #>> '{}')::boolean into v_incl from public.platform_settings where key = 'invoice_prices_include_vat';
  v_vat_rate := coalesce(v_vat_rate, 0.15);
  v_incl := coalesce(v_incl, true);

  select name, phone, email into v_cust from public.users where id = o.user_id;
  select name, phone into v_tech_name, v_tech_phone from public.users where id = o.technician_id;

  v_repair := coalesce(o.accepted_offer_amount, o.final_price, o.estimated_price, 0);
  v_gross := public.order_customer_total(o);
  v_discount := coalesce(o.discount_amount, 0);
  v_device := nullif(trim(coalesce(o.device_brand, '') || ' ' || coalesce(o.device_model, '')), '');

  v_lines := jsonb_build_array(jsonb_build_object(
    'labelEn', coalesce(v_device, 'Device repair') || ' — repair service',
    'labelAr', 'إصلاح ' || coalesce(v_device, 'الجهاز'),
    'qty', 1, 'unitPrice', v_repair, 'amount', v_repair));
  if coalesce(o.delivery_fee, 0) > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'labelEn', 'Delivery / logistics', 'labelAr', 'رسوم التوصيل',
      'qty', 1, 'unitPrice', o.delivery_fee, 'amount', o.delivery_fee));
  end if;
  v_lines := v_lines || coalesce((
    select jsonb_agg(jsonb_build_object(
      'labelEn', coalesce(i->>'name_en', 'Add-on'), 'labelAr', coalesce(i->>'name_ar', 'إضافة'),
      'qty', 1, 'unitPrice', (i->>'price')::numeric, 'amount', (i->>'price')::numeric))
    from jsonb_array_elements(
      coalesce(o.accessories, '[]'::jsonb) || coalesce(o.protection_addons, '[]'::jsonb)) i
    where (i->>'price') is not null), '[]'::jsonb);
  if v_discount > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'labelEn', 'Discount', 'labelAr', 'خصم', 'qty', 1, 'unitPrice', -v_discount, 'amount', -v_discount));
  end if;

  if v_incl then
    v_net := round(v_gross / (1 + v_vat_rate), 2);
    v_vat_amt := round(v_gross - v_net, 2);
  else
    v_net := v_gross;
    v_vat_amt := round(v_gross * v_vat_rate, 2);
    v_gross := v_net + v_vat_amt;
  end if;

  insert into public.invoices (
    invoice_number, order_id, status, currency,
    customer_id, customer_name, customer_phone, customer_email, customer_address,
    technician_id, technician_name, technician_phone, device_label, line_items,
    subtotal, discount_total, vat_rate, vat_amount, total, platform_commission,
    payment_method, payment_status, payment_reference,
    seller_name, seller_vat_number, seller_cr_number, seller_address, zatca_tlv, footer
  ) values (
    public.next_invoice_number(), p_order_id,
    case when o.payment_status = 'paid' then 'paid' else 'issued' end, 'SAR',
    o.user_id, v_cust.name, v_cust.phone, v_cust.email, o.address,
    o.technician_id, v_tech_name, v_tech_phone, v_device, v_lines,
    v_net, v_discount, v_vat_rate, v_vat_amt, v_gross, null,
    o.payment_method, o.payment_status, o.payment_reference,
    v_company, v_vatnum, v_crnum, v_addr,
    public._zatca_tlv(v_company, v_vatnum, now(), v_gross, v_vat_amt), v_footer
  ) returning id into v_id;
  return v_id;
end;
$$;

-- ── 11. Push: a user may only notify people they actually deal with ────────
create or replace function public.notifiable_user_ids(p_caller uuid, p_targets uuid[])
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select distinct t.id
  from unnest(p_targets) as t(id)
  where t.id = p_caller
    or public.is_admin(p_caller)
    or public.is_admin(t.id)
    or exists (select 1 from public.admin_staff s where s.user_id in (t.id, p_caller) and s.is_active)
    or exists (select 1 from public.orders o
               where (o.user_id = p_caller and o.technician_id = t.id)
                  or (o.user_id = t.id and o.technician_id = p_caller))
    or exists (select 1 from public.order_offers f join public.orders o on o.id = f.order_id
               where (o.user_id = p_caller and f.technician_id = t.id)
                  or (o.user_id = t.id and f.technician_id = p_caller))
    or exists (select 1 from public.delivery_tasks d join public.orders o on o.id = d.order_id
               where (d.courier_id = p_caller and t.id in (o.user_id, o.technician_id))
                  or (d.courier_id = t.id and p_caller in (o.user_id, o.technician_id)))
    or exists (select 1 from public.market_threads m
               where (m.buyer_id = p_caller and m.seller_id = t.id)
                  or (m.buyer_id = t.id and m.seller_id = p_caller));
$$;
revoke all on function public.notifiable_user_ids(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.notifiable_user_ids(uuid, uuid[]) to service_role;
