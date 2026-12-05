-- payment_claims.sender_account_* is client bank detail. The claim event used
-- to ship the whole row (minus screenshot_path) to every webhook endpoint —
-- third parties received sender names and account numbers. sender_account_number
-- is now field-encrypted at rest, so the payload would carry ciphertext anyway;
-- strip both sender fields entirely. Automation still gets status, amount,
-- reference number, and invoice number — everything a "client claims they
-- paid" notification needs.
create or replace function public.record_payment_claim_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    insert into public.events (user_id, type, payload)
    values (
      new.user_id,
      case
        when tg_op = 'INSERT' then 'payment.claimed'
        when tg_op = 'UPDATE' and new.status is distinct from old.status then 'payment.claim_reviewed'
        else 'payment.claim_updated'
      end,
      (to_jsonb(new) - 'screenshot_path' - 'sender_account_name' - 'sender_account_number') || jsonb_build_object(
        'invoice_number', (select i.number from public.invoices i where i.id = new.invoice_id)
      )
    );
  exception when others then
    raise warning 'record_payment_claim_event failed: %', sqlerrm;
  end;

  return null;
end;
$$;
