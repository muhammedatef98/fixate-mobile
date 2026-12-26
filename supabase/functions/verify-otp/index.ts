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
    const { data: rows, error: selErr } = await admin
      .from('otp_codes')
      .select('*')
      .eq('email', email).eq('purpose', purpose).is('used_at', null)
      .order('created_at', { ascending: false }).limit(1);
    if (selErr) throw selErr;
    const row = rows?.[0];
    if (!row) {
      return new Response(JSON.stringify({ error: 'No active code. Request a new one.' }), {
        status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }
    if (new Date(row.expires_at) < new Date()) {
      return new Response(JSON.stringify({ error: 'Code expired' }), {
        status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }
    if ((row.attempts ?? 0) >= 5) {
      return new Response(JSON.stringify({ error: 'Too many attempts' }), {
        status: 429, headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }
    if (row.code_hash !== codeHash) {
      await admin.from('otp_codes').update({ attempts: (row.attempts ?? 0) + 1 }).eq('id', row.id);
      return new Response(JSON.stringify({ error: 'Wrong code' }), {
        status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }

    await admin.from('otp_codes').update({ used_at: new Date().toISOString() }).eq('id', row.id);

    // Find or create user
    // (listUsers() only returns the first page, so look the profile up instead)
    const { data: existing, error: lookupErr } = await admin
      .from('users').select('id').ilike('email', email.replace(/[\\%_]/g, '\\$&')).maybeSingle();
    if (lookupErr) throw lookupErr;
    if (!existing) {
      const created = await admin.auth.admin.createUser({
        email, email_confirm: true, user_metadata: { name: email.split('@')[0], role: 'customer' },
      });
      if (created.error) throw created.error;
      const user = created.data.user!;
      await admin.from('users').upsert({
        id: user.id, email, name: email.split('@')[0], role: 'customer',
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
