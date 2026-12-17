-- Quotation lifecycle events for the outbound webhook feed, so n8n / Make /
-- Zapier can react to quote sent / accepted / declined / converted without
-- polling. A dedicated trigger function keeps the shared record_event
-- untouched — the same pattern record_payment_claim_event set.
--
-- Status transitions emit semantic event types; plain edits stay
-- quotation.updated. public_token is stripped from the payload like the
-- invoice feed does — the feed may be relayed to third parties.

create or replace function public.record_quotation_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_type text;
begin
  -- Wrapped so a bug here can never fail the user's actual write.
  begin
    if tg_op = 'DELETE' then
      v_row := to_jsonb(old);
    else
      v_row := to_jsonb(new);
    end if;

    if tg_op = 'INSERT' then
      v_type := 'quotation.created';
    elsif tg_op = 'DELETE' then
      v_type := 'quotation.deleted';
    elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
      v_type := case new.status
        when 'sent' then 'quotation.sent'
        when 'accepted' then 'quotation.accepted'
        when 'declined' then 'quotation.declined'
        when 'converted' then 'quotation.converted'
        else 'quotation.updated'
      end;
    else
      v_type := 'quotation.updated';
    end if;

    insert into public.events (user_id, type, payload)
    values (
      nullif(v_row ->> 'user_id', '')::uuid,
      v_type,
      (v_row - 'public_token') || jsonb_build_object(
        'client_name', (
          select c.name from public.clients c
          where c.id = nullif(v_row ->> 'client_id', '')::uuid
        )
      )
    );
  exception when others then
    raise warning 'record_quotation_event failed: %', sqlerrm;
  end;

  return null;
end;
$$;

-- Internal trigger function: not callable through PostgREST (see
-- 20261210120000_lock_down_trigger_functions).
revoke all on function public.record_quotation_event() from public, anon, authenticated;

drop trigger if exists record_event_quotations on public.quotations;
create trigger record_event_quotations
  after insert or update or delete on public.quotations
  for each row execute function public.record_quotation_event();
