// Supabase Edge Function: capture-paypal-order (retired)
//
// The app no longer offers PayPal. The old version was still callable: it priced
// orders without the accepted offer or delivery fee, and marked them fully paid.
// This stub replaces it; bring PayPal back through create-payment, which uses
// order_customer_total().

// @ts-nocheck — Deno runtime
Deno.serve(() =>
  new Response(JSON.stringify({ error: 'payment_method_retired' }), {
    status: 410,
    headers: { 'Content-Type': 'application/json' },
  })
);
