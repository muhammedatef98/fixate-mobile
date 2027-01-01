-- Email codes: check and record in one locked step, so parallel requests can
-- neither guess past the attempt limit nor use one code twice.

create or replace function public.otp_claim_email_send(
  p_email text, p_purpose text, p_code_hash text,
  p_ttl_minutes int, p_cooldown_seconds int, p_max_per_hour int
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz;
  v_count int;
  v_last timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended('otp_email:' || p_email, 0));
  v_now := clock_timestamp();
  select count(*), max(created_at) into v_count, v_last from public.otp_codes
    where email = p_email and created_at > v_now - interval '1 hour';
  if v_count >= p_max_per_hour or v_last > v_now - make_interval(secs => p_cooldown_seconds) then
    return false;
  end if;
  update public.otp_codes set used_at = v_now
    where email = p_email and purpose = p_purpose and used_at is null;
  insert into public.otp_codes (email, code_hash, purpose, expires_at, created_at)
    values (p_email, p_code_hash, p_purpose, v_now + make_interval(mins => p_ttl_minutes), v_now);
  return true;
end $$;

-- Returns 'ok', 'none', 'expired', 'blocked' or 'wrong'. 'ok' consumes the code.
create or replace function public.otp_claim_email_verify(
  p_email text, p_purpose text, p_code_hash text, p_max_attempts int
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  r public.otp_codes;
begin
  perform pg_advisory_xact_lock(hashtextextended('otp_email:' || p_email, 0));
  select * into r from public.otp_codes
    where email = p_email and purpose = p_purpose and used_at is null
    order by created_at desc limit 1;
  if not found then return 'none'; end if;
  if r.expires_at < clock_timestamp() then return 'expired'; end if;
  if r.attempts >= p_max_attempts then return 'blocked'; end if;
  if r.code_hash <> p_code_hash then
    update public.otp_codes set attempts = attempts + 1 where id = r.id;
    return 'wrong';
  end if;
  update public.otp_codes set used_at = clock_timestamp() where id = r.id;
  return 'ok';
end $$;

revoke all on function public.otp_claim_email_send(text, text, text, int, int, int) from public, anon, authenticated;
revoke all on function public.otp_claim_email_verify(text, text, text, int) from public, anon, authenticated;
grant execute on function public.otp_claim_email_send(text, text, text, int, int, int) to service_role;
grant execute on function public.otp_claim_email_verify(text, text, text, int) to service_role;
