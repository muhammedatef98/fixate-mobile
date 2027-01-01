-- Trigger functions are fired by the database, never called through the API.
revoke execute on function public.orders_normalize_insert(), public.reject_blocked_account(),
  public.stamp_market_comment(), public.guard_admin_escalation(),
  public.guard_community_content(), public.guard_verified_identity()
  from public, anon, authenticated;
