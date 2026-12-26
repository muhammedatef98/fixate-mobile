-- Already applied to production; added here so the repo matches the server.
REVOKE EXECUTE ON FUNCTION public.generate_invoice_for_order(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.support_assign_thread(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.support_close_thread(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_invoice_for_order(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.support_assign_thread(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.support_close_thread(uuid, text) TO authenticated, service_role;
