-- Local test for the email code limits. Run with supabase/tests/run.sh.
\set ON_ERROR_STOP on
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if;
  end loop;
end $$;
create table public.otp_codes (id uuid primary key default gen_random_uuid(), email text not null, code_hash text not null,
  purpose text not null, expires_at timestamptz not null, used_at timestamptz, attempts int not null default 0,
  created_at timestamptz default now());
\ir ../migrations/20270101011232_email_otp_atomic_limits.sql
\ir ../migrations/20270101011232_email_otp_atomic_limits.sql
do $$
declare e text := 'a@example.com'; i int;
begin
  assert public.otp_claim_email_verify(e, 'login', 'good', 5) = 'none', 'no code yet';
  assert public.otp_claim_email_send(e, 'login', 'good', 10, 30, 5), 'first send';
  assert not public.otp_claim_email_send(e, 'login', 'x', 10, 30, 5), 'cooldown';
  assert public.otp_claim_email_verify(e, 'reset_password', 'good', 5) = 'none', 'purposes stay separate';
  for i in 1..5 loop assert public.otp_claim_email_verify(e, 'login', 'bad', 5) = 'wrong', 'guess'; end loop;
  assert public.otp_claim_email_verify(e, 'login', 'good', 5) = 'blocked', 'right code too late';
  update public.otp_codes set created_at = created_at - interval '1 minute';
  assert public.otp_claim_email_send(e, 'login', 'two', 10, 30, 5), 'new code';
  assert (select count(*) = 1 from public.otp_codes where used_at is null), 'old code retired';
  assert public.otp_claim_email_verify(e, 'login', 'two', 5) = 'ok', 'right code';
  assert public.otp_claim_email_verify(e, 'login', 'two', 5) = 'none', 'single use';
  for i in 3..5 loop
    update public.otp_codes set created_at = created_at - interval '1 minute';
    assert public.otp_claim_email_send(e, 'login', 'c' || i, 10, 30, 5), 'within hourly cap';
  end loop;
  update public.otp_codes set created_at = created_at - interval '1 minute';
  assert not public.otp_claim_email_send(e, 'login', 'c6', 10, 30, 5), 'hourly cap';
  update public.otp_codes set expires_at = now() - interval '1 second';
  assert public.otp_claim_email_verify(e, 'login', 'c5', 5) = 'expired', 'expired';
  assert not has_function_privilege('anon', 'public.otp_claim_email_verify(text,text,text,int)', 'execute')
    and not has_function_privilege('authenticated', 'public.otp_claim_email_send(text,text,text,int,int,int)', 'execute'), 'server only';
end $$;
\echo 'email_otp: ok'
