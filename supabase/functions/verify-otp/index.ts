// verify-otp — public invocation. This endpoint is called BEFORE a user
// session exists (it is the endpoint that creates the session), so
// gateway JWT enforcement must stay OFF here. A previous redeploy
// flipped verify_jwt=true and caused production 401s with
// sb-error-code: UNAUTHORIZED_INVALID_JWT_FORMAT — function body never
// ran. Keep verify_jwt:false on every future redeploy.

// @ts-nocheck — Deno runtime
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MAX_ATTEMPTS = 5;
const REJECTIONS: Record<string, [string, number]> = {
  none: ['No active code. Request a new one.', 400],
  expired: ['Code expired', 400],
  blocked: ['Too many attempts', 429],
  wrong: ['Wrong code', 400],
};

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(SUPABASE_URL, SERVICE_KEY);

    const body = await req.json();
    const email = String(body.email ?? '').trim().toLowerCase();
    const code = String(body.code ?? '').trim();
    const purpose = String(body.purpose ?? 'login');

    if (!email || !/^\d{6}$/.test(code)) {
      return new Response(JSON.stringify({ error: 'Invalid input' }), {
        status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }

    const codeHash = await sha256Hex(code);
    // Checked and recorded in one locked step: parallel guesses cannot pass
    // the limit, and a code works only once.
    const { data: outcome, error: claimErr } = await admin.rpc('otp_claim_email_verify', {
      p_email: email, p_purpose: purpose, p_code_hash: codeHash, p_max_attempts: MAX_ATTEMPTS,
    });
    if (claimErr) throw claimErr;
    if (outcome !== 'ok') {
      const [error, status] = REJECTIONS[outcome] ?? ['server_error', 500];
      return new Response(JSON.stringify({ error }), {
        status, headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }

    // Create the account on first login. Ask Auth itself whether the email is
    // taken: public.users.email can differ from the login email.
    const created = await admin.auth.admin.createUser({
      email, email_confirm: true, user_metadata: { name: email.split('@')[0], role: 'customer' },
    });
    if (created.error) {
      const isExisting =
        created.error.code === 'email_exists' || /already.*(registered|exists)/i.test(created.error.message);
      if (!isExisting) throw created.error;
    } else {
      await admin.from('users').upsert({
        id: created.data.user!.id, email, name: email.split('@')[0], role: 'customer',
      });
    }

    const linkRes = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    if (linkRes.error) throw linkRes.error;

    return new Response(
      JSON.stringify({
        ok: true,
        token_hash: linkRes.data.properties?.hashed_token,
        action_link: linkRes.data.properties?.action_link,
        verification_type: linkRes.data.properties?.verification_type,
      }),
      { headers: { ...CORS, 'Content-Type': 'application/json' } }
    );
  } catch (e) {
    console.error('[verify-otp] unhandled', e);
    return new Response(JSON.stringify({ error: 'server_error' }), {
      status: 500, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }
});
