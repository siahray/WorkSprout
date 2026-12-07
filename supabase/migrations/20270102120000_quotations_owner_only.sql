-- Quotations are freelancer-only documents: no client-facing share page, so
-- the public token and the inquiry/response RPCs go away. Statuses stay
-- (draft/sent/accepted/declined/converted) but the owner sets them — a quote
-- can still be tracked through its lifecycle without a public link.

drop function if exists public.quotation_respond(uuid, text, text);
drop function if exists public.quotation_public(uuid);

alter table public.quotations
  drop column if exists public_token,
  drop column if exists inquiry,
  drop column if exists inquiry_at;
