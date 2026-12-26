// Supabase Edge Function: send-otp — emails a 6-digit code (Resend).
// Required secret: RESEND_API_KEY. Deployed with verify_jwt = false.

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

const EMAIL_HTML = (code: string, lang: 'ar' | 'en') => {
  const isAr = lang === 'ar';
  return `<!doctype html><html dir="${isAr ? 'rtl' : 'ltr'}"><body style="font-family:Arial,Tahoma,sans-serif;background:#f9fafb;padding:24px;">
  <div style="max-width:480px;margin:0 auto;background:#fff;border-radius:16px;padding:32px;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
    <h2 style="color:#1f2937;margin:0 0 8px;text-align:center;">${isAr ? 'كود التحقّق' : 'Verification Code'}</h2>
    <p style="color:#6b7280;text-align:center;margin:0 0 24px;">${isAr ? 'استخدم هذا الكود لإكمال العملية' : 'Use this code to continue'}</p>
    <div style="background:#10b981;color:#fff;padding:20px;text-align:center;letter-spacing:12px;border-radius:12px;font-size:36px;font-weight:bold;">${code}</div>
    <p style="color:#6b7280;text-align:center;margin-top:24px;font-size:13px;">${isAr ? 'صالح لمدة 10 دقائق. إذا لم تطلب هذا الكود، تجاهل الرسالة.' : 'Valid for 10 minutes. If you did not request this, ignore this email.'}</p>
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
    <p style="color:#9ca3af;text-align:center;font-size:11px;margin:0;">Fixatee — ${isAr ? 'صيانة الأجهزة الإلكترونية' : 'Device Repair Platform'}</p>
  </div>
</body></html>`;
};

const RESEND_COOLDOWN_MS = 30_000;
const MAX_CODES_PER_HOUR = 5;

const randomCode = () =>
  String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') || '';
    const FROM = Deno.env.get('RESEND_FROM') || 'Fixatee <onboarding@resend.dev>';
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const body = await req.json();
    const email = String(body.email ?? '').trim().toLowerCase();
    const purpose = String(body.purpose ?? 'login');
    const lang: 'ar' | 'en' = body.lang === 'en' ? 'en' : 'ar';

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return new Response(JSON.stringify({ error: 'Invalid email' }), {
        status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }
    if (!['login', 'verify_email', 'reset_password'].includes(purpose)) {
      return new Response(JSON.stringify({ error: 'Invalid purpose' }), {
        status: 400, headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_KEY);

    // Each new code brings five more guesses, so sends must be limited too.
    const { data: recent, error: recentErr } = await admin.from('otp_codes')
      .select('created_at')
      .eq('email', email)
      .gte('created_at', new Date(Date.now() - 60 * 60 * 1000).toISOString())
      .order('created_at', { ascending: false });
    if (recentErr) throw recentErr;
    const lastSentMs = recent?.length ? new Date(recent[0].created_at).getTime() : 0;
    if ((recent?.length ?? 0) >= MAX_CODES_PER_HOUR || Date.now() - lastSentMs < RESEND_COOLDOWN_MS) {
      return new Response(JSON.stringify({ error: 'Too many requests. Try again later.' }), {
        status: 429, headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }

    const code = randomCode();
    const codeHash = await sha256Hex(code);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    await admin.from('otp_codes')
      .update({ used_at: new Date().toISOString() })
      .eq('email', email).eq('purpose', purpose).is('used_at', null);

    const { error: insertErr } = await admin.from('otp_codes').insert({
      email, code_hash: codeHash, purpose, expires_at: expiresAt,
    });
    if (insertErr) throw insertErr;

    const subject = lang === 'ar' ? 'كود التحقّق - Fixatee' : 'Your Fixatee verification code';

    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [email], subject, html: EMAIL_HTML(code, lang) }),
    });
    if (!resp.ok) {
      console.error('[send-otp] Resend failed', resp.status, (await resp.text()).slice(0, 300));
      return new Response(JSON.stringify({ error: 'Email send failed' }), {
        status: 502, headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    console.error('[send-otp] unhandled', e);
    return new Response(JSON.stringify({ error: 'server_error' }), {
      status: 500, headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }
});
