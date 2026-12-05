-- Internal trigger functions must not be callable through PostgREST. Each is
-- SECURITY DEFINER, so an authenticated user could otherwise invoke them
-- directly via /rest/v1/rpc outside the trigger context they were written for.
-- EXECUTE is not required for a trigger to fire, so revoking it here is safe.
revoke all on function public.assign_inbox_address() from public, anon, authenticated;
revoke all on function public.record_event() from public, anon, authenticated;
revoke all on function public.notify_payment_claim() from public, anon, authenticated;
revoke all on function public.notify_inbound_email() from public, anon, authenticated;
revoke all on function public.enqueue_webhook_deliveries() from public, anon, authenticated;
revoke all on function public.record_payment_claim_event() from public, anon, authenticated;
