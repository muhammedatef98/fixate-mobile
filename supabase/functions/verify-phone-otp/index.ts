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

async function findExistingAuthUser(
  admin: ReturnType<typeof createClient>,
  phone: string,
  syntheticEmail: string,
): Promise<{ id: string; email: string } | null> {
  const phoneDigits = phone.replace(/[^0-9]/g, '');
  let page = 1;
  const perPage = 200;
  while (true) {
    const { data: list, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const users = list?.users ?? [];
    const found = users.find(
      (u: any) =>
        u.email === syntheticEmail ||
        u.phone === phone ||
        u.phone === phoneDigits ||
        (u.phone && u.phone.replace(/[^0-9]/g, '') === phoneDigits)
    );
    if (found) return { id: found.id, email: found.email ?? syntheticEmail };
    if (users.length < perPage) return null;
    page++;
    if (page > 50) return null; // hard safety cap
  }
}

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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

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

    // ── Rate limit ───────────────────────────────────────────────
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const { data: rateRow } = await supabase
      .from('otp_rate_limits')
      .select('phone, verify_window_start, verify_attempts')
      .eq('phone', phone)
      .maybeSingle();

    const windowMs = VERIFY_WINDOW_MINUTES * 60 * 1000;
    let attemptsInWindow = 0;
    let windowStart = nowIso;
    if (rateRow?.verify_window_start) {
      const ws = new Date(rateRow.verify_window_start).getTime();
      if (nowMs - ws < windowMs) {
        attemptsInWindow = rateRow.verify_attempts ?? 0;
        windowStart = rateRow.verify_window_start;
      }
    }

    if (attemptsInWindow >= VERIFY_MAX_ATTEMPTS) {
      return new Response(
        JSON.stringify({ error: 'too_many_attempts' }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // ── Authentica verify ────────────────────────────────────────
    const verify = await callAuthenticaVerify(phone, cleanCode);

    if (verify.upstream_5xx) {
      return new Response(
        JSON.stringify({ error: 'token_failed' }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!verify.matched) {
      await supabase
        .from('otp_rate_limits')
        .upsert(
          {
            phone,
            verify_window_start: windowStart,
            verify_attempts: attemptsInWindow + 1,
            updated_at: nowIso,
          },
          { onConflict: 'phone' }
        );
      return new Response(
        JSON.stringify({
          error: 'wrong_code',
          attempts_remaining: Math.max(0, VERIFY_MAX_ATTEMPTS - attemptsInWindow - 1),
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // ── Find OR create the auth user ─────────────────────────────
    const syntheticEmail = phoneToSyntheticEmail(phone);
    let existing: { id: string; email: string } | null = null;
    try {
      existing = await findExistingAuthUser(supabase, phone, syntheticEmail);
    } catch (e: any) {
      console.error('[verify-phone-otp] findExistingAuthUser threw', e?.message ?? e);
      return new Response(
        JSON.stringify({ error: 'user_create_failed' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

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

    // Reset the verify counter on success.
    await supabase
      .from('otp_rate_limits')
      .upsert(
        {
          phone,
          verify_window_start: nowIso,
          verify_attempts: 0,
          updated_at: nowIso,
        },
        { onConflict: 'phone' }
      );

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
