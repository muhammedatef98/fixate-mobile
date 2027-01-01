-- Local test for the phone sign-in limits. Run with supabase/tests/run.sh.
\set ON_ERROR_STOP on
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if;
  end loop;
end $$;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), phone text, email text,
  created_at timestamptz default now(), deleted_at timestamptz);
create table public.otp_rate_limits (phone text primary key, last_sent_at timestamptz,
  send_window_start timestamptz not null default now(), send_attempts int not null default 0,
  verify_window_start timestamptz not null default now(), verify_attempts int not null default 0,
  updated_at timestamptz not null default now());
\ir ../migrations/20261231235826_phone_otp_single_round_trip.sql
\ir ../migrations/20261231235826_phone_otp_single_round_trip.sql

do $$
declare j jsonb; p text := '+966500000001'; i int; owner uuid; other uuid;
begin
  -- Sending: cooldown, release after a failed SMS, daily cap, reset after a day.
  j := public.otp_claim_send(p, 30, 8);
  assert (j->>'allowed')::boolean, 'first send allowed';
  assert public.otp_claim_send(p, 30, 8)->>'reason' = 'cooldown', 'second send waits';
  assert (public.otp_claim_send(p, 30, 8)->>'retry_after_seconds')::int between 1 and 30, 'wait time given';
  perform public.otp_release_send(p, (j->>'claimed_at')::timestamptz, (j->>'previous_sent_at')::timestamptz);
  assert (select send_attempts = 0 and last_sent_at is null from public.otp_rate_limits where phone = p), 'failed send refunded';
  for i in 1..8 loop
    assert (public.otp_claim_send(p, 30, 8)->>'allowed')::boolean, 'send within cap';
    update public.otp_rate_limits set last_sent_at = now() - interval '1 minute' where phone = p;
  end loop;
  assert public.otp_claim_send(p, 30, 8)->>'reason' = 'daily_limit', 'daily cap holds';
  update public.otp_rate_limits set last_sent_at = now() - interval '25 hours' where phone = p;
  assert (public.otp_claim_send(p, 30, 8)->>'allowed')::boolean, 'cap resets after a day';

  -- Verifying: five tries, then blocked until the window passes or a success.
  for i in 1..5 loop
    j := public.otp_claim_verify(p, 15, 5);
    assert (j->>'allowed')::boolean and (j->>'attempts_remaining')::int = 5 - i, 'try ' || i;
  end loop;
  assert not (public.otp_claim_verify(p, 15, 5)->>'allowed')::boolean, 'sixth try blocked';
  perform public.otp_settle_verify(p, false);
  assert (public.otp_claim_verify(p, 15, 5)->>'allowed')::boolean, 'outage gives one try back';
  assert not (public.otp_claim_verify(p, 15, 5)->>'allowed')::boolean, 'and only one';
  update public.otp_rate_limits set verify_window_start = now() - interval '16 minutes' where phone = p;
  assert (public.otp_claim_verify(p, 15, 5)->>'attempts_remaining')::int = 4, 'window reset';
  perform public.otp_settle_verify(p, true);
  assert (select verify_attempts = 0 from public.otp_rate_limits where phone = p), 'success clears';

  -- Account lookup.
  assert public.otp_claim_verify(p, 15, 5)->>'user_id' is null, 'unknown phone';
  insert into auth.users (email) values ('966500000001@phone.fixate.local') returning id into other;
  assert (public.otp_claim_verify(p, 15, 5)->>'user_id')::uuid = other, 'found by placeholder email';
  insert into auth.users (phone, email) values ('966500000001', 'real@example.com') returning id into owner;
  j := public.otp_claim_verify(p, 15, 5);
  assert (j->>'user_id')::uuid = owner and j->>'email' = 'real@example.com', 'phone owner wins';
  insert into auth.users (phone, email) values ('966500000012', 'near@example.com');
  assert public.otp_claim_verify('+966500000002', 15, 5)->>'user_id' is null, 'no near match';

  assert not has_function_privilege('anon', 'public.otp_claim_verify(text,int,int)', 'execute')
    and not has_function_privilege('authenticated', 'public.otp_claim_verify(text,int,int)', 'execute')
    and not has_function_privilege('anon', 'public.otp_claim_send(text,int,int)', 'execute')
    and not has_function_privilege('authenticated', 'public.otp_settle_verify(text,boolean)', 'execute')
    and not has_function_privilege('authenticated', 'public.otp_release_send(text,timestamptz,timestamptz)', 'execute')
    and has_function_privilege('service_role', 'public.otp_claim_verify(text,int,int)', 'execute'), 'server only';
end $$;
\echo 'phone_otp: ok'
