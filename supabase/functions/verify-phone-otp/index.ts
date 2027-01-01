// Supabase Edge Function: verify-phone-otp
//
// Authentica-managed OTP verification:
//   1. Client posts { phone, code }.
//   2. We rate-limit (max 5 verify attempts per 15 min per phone).
//   3. We POST to Authentica /verify-otp. They own the code and validate it.
//   4. On success, find-or-create the Supabase Auth user keyed on this phone,
//      mint a magic-link token_hash against THE USER'S ACTUAL EMAIL (never
//      overwrite an existing real email with a synthetic one), and return
//      so the client can call supabase.auth.verifyOtp({ type: 'magiclink' })
//      to establish a session.
//
// Required secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, AUTHENTICA_API_KEY.
// Optional secrets: AUTHENTICA_BASE_URL (default https://api.authentica.sa/api/v2).
// Deployed with verify_jwt = false (anonymous users must reach this).

// @ts-nocheck — Deno runtime
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const VERIFY_MAX_ATTEMPTS = 5;
const VERIFY_WINDOW_MINUTES = 15;

const AUTHENTICA_API_KEY = Deno.env.get('AUTHENTICA_API_KEY') ?? '';
const AUTHENTICA_BASE_URL_RAW = Deno.env.get('AUTHENTICA_BASE_URL') ?? 'https://api.authentica.sa/api/v2';
const AUTHENTICA_BASE_URL = (() => {
  const trimmed = AUTHENTICA_BASE_URL_RAW.replace(/\/+$/, '');
  return /\/api\/v\d+$/.test(trimmed) ? trimmed : `${trimmed}/api/v2`;
})();

// Server-side normalization: accept 05XXX, 5XXX, 966XXX, +966XXX, with
// or without spaces / dashes. Always emit canonical +9665XXXXXXXX.
const normalizePhone = (raw: string): string | null => {
  if (!raw) return null;
  let s = String(raw).replace(/[\s-]/g, '').replace(/^00/, '+');
  if (s.startsWith('+9665') && /^\+9665\d{8}$/.test(s)) return s;
  if (s.startsWith('9665') && /^9665\d{8}$/.test(s)) return '+' + s;
  if (s.startsWith('05') && /^05\d{8}$/.test(s)) return '+966' + s.slice(1);
  if (/^5\d{8}$/.test(s)) return '+966' + s;
  return null;
};

// Synthetic email used ONLY when creating a brand-new account. We never
// overwrite an existing real email with this — that would lock the user
// out of email/password login.
const phoneToSyntheticEmail = (phone: string) =>
  `${phone.replace(/[^0-9]/g, '')}@phone.fixate.local`;

const callAuthenticaVerify = async (phone: string, code: string) => {
  // Fail closed: without the provider key no code can be trusted.
  if (!AUTHENTICA_API_KEY) {
    console.error('[verify-phone-otp] AUTHENTICA_API_KEY is not set');
    return { matched: false, upstream_5xx: true };
  }

  const res = await fetch(`${AUTHENTICA_BASE_URL}/verify-otp`, {
    method: 'POST',
    headers: {
      'X-Authorization': AUTHENTICA_API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ phone, otp: code }),
  });

  const payload = await res.json().catch(() => null);

  if (res.status >= 500) {
    console.error(`[verify-phone-otp] Authentica 5xx (${res.status})`, payload);
    return { matched: false, upstream_5xx: true };
  }

  const explicitlyFailed =
    payload &&
    (payload.status === false ||
      payload.success === false ||
      payload.verified === false);

  const matched = res.ok && payload && !explicitlyFailed;
  return { matched };
};

// Bookkeeping the user should not wait for. Keeps the worker alive until done.
const inBackground = (name: string, call: PromiseLike<{ error: any }>) => {
  const task = Promise.resolve(call)
    .then(({ error }) => { if (error) console.error(`[verify-phone-otp] ${name} failed`, error.message); })
    .catch((e) => console.error(`[verify-phone-otp] ${name} threw`, e?.message ?? e));
  (globalThis as any).EdgeRuntime?.waitUntil?.(task);
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const startedAt = Date.now();
  try {
    const body = await req.json().catch(() => ({}));
    const cleanCode = String(body.code ?? '').replace(/\s/g, '').trim();
    const phone = normalizePhone(String(body.phone ?? ''));

    if (!phone || !/^\d{4,8}$/.test(cleanCode)) {
      return new Response(
        JSON.stringify({ error: 'invalid_input' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    // ── Rate limit + account lookup, in one database call ────────
    // The attempt is recorded before the provider is asked, so parallel
    // guesses cannot get past the limit.
    const { data: claim, error: claimErr } = await supabase.rpc('otp_claim_verify', {
      p_phone: phone,
      p_window_minutes: VERIFY_WINDOW_MINUTES,
      p_max_attempts: VERIFY_MAX_ATTEMPTS,
    });
    if (claimErr || !claim) throw claimErr ?? new Error('otp_claim_verify returned nothing');
    if (!claim.allowed) {
      return new Response(
        JSON.stringify({ error: 'too_many_attempts' }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    const settle = (verified: boolean) =>
      inBackground('otp_settle_verify', supabase.rpc('otp_settle_verify', { p_phone: phone, p_verified: verified }));

    // ── Authentica verify ────────────────────────────────────────
    const providerStart = Date.now();
    let verify: { matched: boolean; upstream_5xx?: boolean };
    try {
      verify = await callAuthenticaVerify(phone, cleanCode);
    } catch (e) {
      settle(false);
      throw e;
    }
    const providerMs = Date.now() - providerStart;

    if (verify.upstream_5xx) {
      settle(false);
      return new Response(
        JSON.stringify({ error: 'token_failed' }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!verify.matched) {
      return new Response(
        JSON.stringify({ error: 'wrong_code', attempts_remaining: claim.attempts_remaining }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // ── Use the account we found, or create one ──────────────────
    const syntheticEmail = phoneToSyntheticEmail(phone);
    const existing: { id: string; email: string | null } | null =
      claim.user_id ? { id: claim.user_id, email: claim.email } : null;

    let userId: string;
    let emailForMagicLink: string;

    if (existing) {
      // Returning user. Use their EXISTING email for the magic link —
      // never overwrite a real signup email with the synthetic one.
      userId = existing.id;
      emailForMagicLink = existing.email || syntheticEmail;

      // If we somehow have a user with no email at all, patch in the
      // synthetic so we can still mint a magic link.
      if (!existing.email) {
        const { error: patchErr } = await supabase.auth.admin.updateUserById(userId, {
          email: syntheticEmail,
          email_confirm: true,
        });
        if (patchErr) {
          console.error('[verify-phone-otp] updateUserById patch failed', patchErr.message);
          return new Response(
            JSON.stringify({ error: 'user_create_failed' }),
            { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
        emailForMagicLink = syntheticEmail;
      }
    } else {
      // Brand-new account. Create with the synthetic email.
      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email: syntheticEmail,
        phone,
        email_confirm: true,
        phone_confirm: true,
        user_metadata: { phone, signup_method: 'phone_otp_authentica' },
      });
      if (createErr || !created?.user) {
        console.error('[verify-phone-otp] createUser failed', createErr?.message);
        return new Response(
          JSON.stringify({ error: 'user_create_failed' }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      userId = created.user.id;
      emailForMagicLink = syntheticEmail;
    }

    // ── Mint magic link ─────────────────────────────────────────
    const { data: link, error: linkErr } = await supabase.auth.admin.generateLink({
      type: 'magiclink',
      email: emailForMagicLink,
    });
    if (linkErr || !link?.properties?.hashed_token) {
      console.error('[verify-phone-otp] generateLink failed', linkErr?.message);
      return new Response(
        JSON.stringify({ error: 'token_failed' }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    settle(true);
    console.log(`[verify-phone-otp] provider=${providerMs}ms total=${Date.now() - startedAt}ms`);

    return new Response(
      JSON.stringify({ ok: true, token_hash: link.properties.hashed_token, user_id: userId }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (e: any) {
    console.error('[verify-phone-otp] unhandled', e?.message ?? e);
    return new Response(
      JSON.stringify({ error: 'token_failed' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
