// Supabase Edge Function: delete-account
//
// Permanently deletes the calling user. Required by Apple App Store Guideline 5.1.1(v)
// and Google Play "Account deletion" policy for any app that supports user accounts.
//
// Flow:
//   1. Verify the JWT in the Authorization header — get the caller's user_id.
//   2. List the user's stored files (ID scans, order photos, avatar, ...).
//   3. Delete the auth.users row. Foreign keys cascade to every owned row in one
//      transaction, so a failure here leaves the account fully intact.
//   4. Remove the files listed in step 2.
//
// Issued invoices are kept (their order link is cleared) for tax records.
//
// Required secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// Deploy with: supabase functions deploy delete-account

// @ts-nocheck — Deno runtime, not Node
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { collectUserFiles, removeFiles } from './storageCleanup.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const ORDER_PAGE = 1000;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  try {
    const url = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !serviceRoleKey) return json({ error: 'server_not_configured' }, 500);

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'unauthorized' }, 401);
    const userClient = createClient(url, serviceRoleKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) return json({ error: 'unauthorized' }, 401);

    const admin = createClient(url, serviceRoleKey);
    const orderIds = await listOrderIds(admin, user.id);
    const files = await collectUserFiles(admin.storage, user.id, orderIds);

    const { error: delErr } = await admin.auth.admin.deleteUser(user.id);
    if (delErr) {
      console.error('delete-account: deleteUser failed', user.id, delErr.message);
      return json({ error: 'delete_failed' }, 500);
    }

    const failedBuckets = await removeFiles(admin.storage, files);
    if (failedBuckets.length) {
      // The account is gone, so this needs a manual cleanup by user id.
      console.error('delete-account: files left behind', user.id, failedBuckets.join(','));
    }
    return json({ ok: true });
  } catch (err) {
    console.error('delete-account failed', (err as Error)?.message ?? String(err));
    return json({ error: 'delete_failed' }, 500);
  }
});

async function listOrderIds(admin, userId: string): Promise<string[]> {
  const ids: string[] = [];
  for (let from = 0; ; from += ORDER_PAGE) {
    const { data, error } = await admin
      .from('orders').select('id').eq('user_id', userId).order('id')
      .range(from, from + ORDER_PAGE - 1);
    if (error) throw error;
    ids.push(...data.map((o) => o.id));
    if (data.length < ORDER_PAGE) return ids;
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
