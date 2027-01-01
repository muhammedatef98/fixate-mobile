// Supabase Edge Function: signup
//
// Auto-confirms new accounts so the app doesn't depend on Supabase SMTP.
// Without this, supabase.auth.signUp() returns "Error sending confirmation
// email" until SMTP is configured at the project level.
//
// Flow:
//   1. Client posts { email, password, name, role, phone? }.
//   2. We use the service-role admin API to create the user with
//      email_confirm: true so they can sign in immediately.
//   3. The handle_new_user trigger inserts the matching public.users row.
//   4. Client receives { ok, userId } and immediately calls signInWithPassword.
//
// Required secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// Deployed with verify_jwt = false (no auth required to create an account).

// @ts-nocheck — Deno runtime
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

// Reserved for accounts created by phone OTP (verify-phone-otp). Letting
// someone register one with a password would pre-hijack that phone's account.
const PHONE_EMAIL_DOMAIN = '@phone.fixate.local';

// Same rules as utils/validation.ts in the app.
const isStrongPassword = (p: unknown): p is string =>
  typeof p === 'string' &&
  p.length >= 8 &&
  p.length <= 72 &&
  /[A-Z]/.test(p) &&
  /[a-z]/.test(p) &&
  /[0-9]/.test(p) &&
  /[!@#$%^&*(),.?":{}|<>]/.test(p);

// Generous because mobile carriers put many customers behind one IP.
const MAX_SIGNUPS_PER_IP = 20;
const SIGNUP_WINDOW_MS = 60 * 60 * 1000;

async function isIpRateLimited(admin: any, req: Request): Promise<boolean> {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
  if (!ip) return false;
  const key = `ip:${ip}`;
  const now = new Date();
  const { data: row } = await admin
    .from('signup_rate_limits')
    .select('window_start, attempts')
    .eq('key', key)
    .maybeSingle();
  const inWindow =
    !!row && now.getTime() - new Date(row.window_start).getTime() < SIGNUP_WINDOW_MS;
  const attempts = inWindow ? row.attempts + 1 : 1;
  await admin.from('signup_rate_limits').upsert({
    key,
    kind: 'ip',
    window_start: inWindow ? row.window_start : now.toISOString(),
    attempts,
    last_attempt_at: now.toISOString(),
  });
  return attempts > MAX_SIGNUPS_PER_IP;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const url = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !serviceRoleKey) return json({ error: 'Server not configured' }, 500);

    const body = await req.json().catch(() => ({}));
    const { password, name, role, phone } = body || {};
    const email = String(body?.email ?? '').trim().toLowerCase();

    if (!isEmail(email) || email.endsWith(PHONE_EMAIL_DOMAIN)) {
      return json({ error: 'Invalid email' }, 400);
    }
    if (!isStrongPassword(password)) {
      return json(
        { error: 'Password must be 8+ characters with upper, lower, number and symbol' },
        400,
      );
    }
    if (!name || typeof name !== 'string' || !name.trim()) {
      return json({ error: 'Name is required' }, 400);
    }
    const safeRole =
      role === 'technician' ? 'technician' : role === 'courier' ? 'courier' : 'customer';

    const admin = createClient(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    if (await isIpRateLimited(admin, req)) {
      return json({ error: 'Too many attempts. Try again later.' }, 429);
    }

    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        name: name.trim(),
        role: safeRole,
        user_type: safeRole,
        phone: phone ?? null,
      },
    });

    if (error) {
      const status = /already|exists|duplicate/i.test(error.message) ? 409 : 400;
      return json({ error: error.message }, status);
    }

    const userId = data.user?.id;

    // Backfill public.users defensively in case the handle_new_user trigger
    // is missing on this project — upsert is a no-op if the trigger already ran.
    if (userId) {
      await admin
        .from('users')
        .upsert(
          { id: userId, email, name: name.trim(), role: safeRole, phone: phone ?? null },
          { onConflict: 'id' }
        )
        .then(() => {}, (e) => console.error('users upsert failed', e));
    }

    return json({ ok: true, userId });
  } catch (err) {
    console.error('signup failed', err);
    return json({ error: 'Server error' }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
