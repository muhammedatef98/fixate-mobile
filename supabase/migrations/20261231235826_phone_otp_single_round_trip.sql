-- Phone sign-in: check the limit, record the attempt and find the account in
-- one call. The edge functions run far from the database, so every separate
-- query costs a visible delay. Recording the attempt BEFORE asking the SMS
-- provider also stops parallel requests from slipping past the limits.

create or replace function public.otp_claim_send(
  p_phone text, p_cooldown_seconds int, p_daily_cap int
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.otp_rate_limits;
  v_now timestamptz := clock_timestamp();
  v_attempts int := 0;
begin
  insert into public.otp_rate_limits (phone) values (p_phone) on conflict (phone) do nothing;
  select * into r from public.otp_rate_limits where phone = p_phone for update;
  v_now := clock_timestamp();

  if r.last_sent_at > v_now - make_interval(secs => p_cooldown_seconds) then
    return jsonb_build_object('allowed', false, 'reason', 'cooldown', 'retry_after_seconds',
      ceil(p_cooldown_seconds - extract(epoch from v_now - r.last_sent_at)));
  end if;
  if r.last_sent_at > v_now - interval '24 hours' then
    v_attempts := r.send_attempts;
  end if;
  if v_attempts >= p_daily_cap then
    return jsonb_build_object('allowed', false, 'reason', 'daily_limit');
  end if;

  update public.otp_rate_limits
    set last_sent_at = v_now, send_attempts = v_attempts + 1, updated_at = v_now
    where phone = p_phone;
  return jsonb_build_object('allowed', true, 'claimed_at', v_now, 'previous_sent_at', r.last_sent_at);
end $$;

-- The SMS never went out: give the attempt back so the user can retry now.
create or replace function public.otp_release_send(
  p_phone text, p_claimed_at timestamptz, p_previous_sent_at timestamptz
) returns void
language sql security definer set search_path = '' as $$
  update public.otp_rate_limits
    set last_sent_at = p_previous_sent_at, send_attempts = greatest(0, send_attempts - 1), updated_at = now()
    where phone = p_phone and last_sent_at = p_claimed_at;
$$;

create or replace function public.otp_claim_verify(
  p_phone text, p_window_minutes int, p_max_attempts int
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.otp_rate_limits;
  v_now timestamptz;
  v_digits text := regexp_replace(p_phone, '[^0-9]', '', 'g');
  v_user_id uuid;
  v_email text;
begin
  insert into public.otp_rate_limits (phone) values (p_phone) on conflict (phone) do nothing;
  select * into r from public.otp_rate_limits where phone = p_phone for update;
  v_now := clock_timestamp();

  if r.verify_window_start <= v_now - make_interval(mins => p_window_minutes) then
    r.verify_attempts := 0;
  end if;
  if r.verify_attempts >= p_max_attempts then
    return jsonb_build_object('allowed', false);
  end if;
  if r.verify_attempts = 0 then
    r.verify_window_start := v_now;
  end if;
  update public.otp_rate_limits
    set verify_window_start = r.verify_window_start, verify_attempts = r.verify_attempts + 1, updated_at = v_now
    where phone = p_phone;

  -- A verified phone wins over the placeholder email given to phone-only accounts.
  select u.id, u.email into v_user_id, v_email from auth.users u
    where u.deleted_at is null
      and (u.phone in (v_digits, '+' || v_digits) or u.email = v_digits || '@phone.fixate.local')
    order by (u.phone in (v_digits, '+' || v_digits)) desc nulls last, u.created_at
    limit 1;

  return jsonb_build_object('allowed', true, 'user_id', v_user_id, 'email', v_email,
    'attempts_remaining', p_max_attempts - r.verify_attempts - 1);
end $$;

-- Success clears the counter; a provider outage only gives one attempt back.
create or replace function public.otp_settle_verify(p_phone text, p_verified boolean) returns void
language sql security definer set search_path = '' as $$
  update public.otp_rate_limits
    set verify_attempts = case when p_verified then 0 else greatest(0, verify_attempts - 1) end, updated_at = now()
    where phone = p_phone;
$$;

-- Server only: these expose which account a phone belongs to.
revoke all on function public.otp_claim_send(text, int, int) from public, anon, authenticated;
revoke all on function public.otp_release_send(text, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.otp_claim_verify(text, int, int) from public, anon, authenticated;
revoke all on function public.otp_settle_verify(text, boolean) from public, anon, authenticated;
grant execute on function public.otp_claim_send(text, int, int) to service_role;
grant execute on function public.otp_release_send(text, timestamptz, timestamptz) to service_role;
grant execute on function public.otp_claim_verify(text, int, int) to service_role;
grant execute on function public.otp_settle_verify(text, boolean) to service_role;
