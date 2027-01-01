// Supabase Edge Function: send-phone-otp
//
// Authentica-managed OTP flow:
//   1. Client posts { phone } in E.164 format (+9665XXXXXXXX).
//   2. We rate-limit (max 1 send per 30s per phone, tracked in otp_rate_limits).
//   3. We POST to Authentica /send-otp; Authentica generates the code and sends
//      the SMS. We never see or store the code — verify-phone-otp asks
//      Authentica to validate it later.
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

const OTP_TTL_SECONDS = 300;
const RESEND_COOLDOWN_SECONDS = 30;
// Rolling-window cap: at most DAILY_SEND_CAP paid SMS per phone per 24h.
// Enforced by otp_claim_send (SMS-pumping cost control).
const DAILY_SEND_CAP = 8;

const AUTHENTICA_API_KEY = Deno.env.get('AUTHENTICA_API_KEY') ?? '';
const AUTHENTICA_BASE_URL_RAW = Deno.env.get('AUTHENTICA_BASE_URL') ?? 'https://api.authentica.sa/api/v2';
const AUTHENTICA_BASE_URL = (() => {
  const trimmed = AUTHENTICA_BASE_URL_RAW.replace(/\/+$/, '');
  return /\/api\/v\d+$/.test(trimmed) ? trimmed : `${trimmed}/api/v2`;
})();
const AUTHENTICA_METHOD = Deno.env.get('AUTHENTICA_METHOD') ?? 'sms';
const AUTHENTICA_TEMPLATE_ID = Deno.env.get('AUTHENTICA_TEMPLATE_ID') ?? '';

const isE164Saudi = (s: string) => /^\+9665\d{8}$/.test(s);

// Authentica-side send. They generate the code and dispatch the SMS.
const callAuthenticaSend = async (phone: string) => {
  if (!AUTHENTICA_API_KEY) {
    console.error('[send-phone-otp] AUTHENTICA_API_KEY is not set');
    return { ok: false };
  }

  const res = await fetch(`${AUTHENTICA_BASE_URL}/send-otp`, {
    method: 'POST',
    headers: {
      'X-Authorization': AUTHENTICA_API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      phone,
      method: AUTHENTICA_METHOD,
      ...(AUTHENTICA_TEMPLATE_ID ? { template_id: Number(AUTHENTICA_TEMPLATE_ID) || AUTHENTICA_TEMPLATE_ID } : {}),
    }),
  });

  const payload = await res.json().catch(() => null);

  // Treat any 2xx as success unless Authentica explicitly signals failure.
  const explicitlyFailed =
    payload &&
    (
      payload.status === false ||
      payload.success === false ||
      payload.error ||
      payload.errors
    );

  if (!res.ok || explicitlyFailed) {
    const preview = JSON.stringify(payload)?.slice(0, 300) ?? '';
    console.error(`[send-phone-otp] Authentica send-otp failed (${res.status}): ${preview}`);
    return { ok: false };
  }

  return { ok: true };
};

// Bookkeeping the user should not wait for. Keeps the worker alive until done.
const inBackground = (name: string, call: PromiseLike<{ error: any }>) => {
  const task = Promise.resolve(call)
    .then(({ error }) => { if (error) console.error(`[send-phone-otp] ${name} failed`, error.message); })
    .catch((e) => console.error(`[send-phone-otp] ${name} threw`, e?.message ?? e));
  (globalThis as any).EdgeRuntime?.waitUntil?.(task);
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const startedAt = Date.now();
  try {
    const { phone } = await req.json().catch(() => ({}));
    if (!phone || !isE164Saudi(phone)) {
      return new Response(
        JSON.stringify({ error: 'invalid_phone' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    // Checks the limits and records this send in one database call.
    const { data: claim, error: claimErr } = await supabase.rpc('otp_claim_send', {
      p_phone: phone,
      p_cooldown_seconds: RESEND_COOLDOWN_SECONDS,
      p_daily_cap: DAILY_SEND_CAP,
    });
    if (claimErr || !claim) throw claimErr ?? new Error('otp_claim_send returned nothing');
    if (!claim.allowed) {
      return new Response(
        JSON.stringify({ error: claim.reason, retry_after_seconds: claim.retry_after_seconds }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Ask Authentica to generate + send the OTP.
    const release = () => inBackground('otp_release_send', supabase.rpc('otp_release_send', {
      p_phone: phone,
      p_claimed_at: claim.claimed_at,
      p_previous_sent_at: claim.previous_sent_at,
    }));
    const providerStart = Date.now();
    let send: { ok: boolean };
    try {
      send = await callAuthenticaSend(phone);
    } catch (e) {
      release();
      throw e;
    }
    console.log(`[send-phone-otp] provider=${Date.now() - providerStart}ms total=${Date.now() - startedAt}ms`);
    if (!send.ok) {
      release();
      return new Response(
        JSON.stringify({ error: 'send_failed' }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ ok: true, expires_in: OTP_TTL_SECONDS }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (e) {
    console.error('[send-phone-otp] unhandled', e);
    return new Response(
      JSON.stringify({ error: 'server_error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
