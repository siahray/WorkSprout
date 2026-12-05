-- Harden the public beta waitlist insert.
--
-- `beta_signups` is writable by the `anon` role (the landing page has no
-- session), so the form action is not the only way in: the publishable key can
-- POST straight to PostgREST and skip every server-side check. These CHECKs
-- are the real boundary, capping what an anonymous caller can store.

alter table public.beta_signups
  drop constraint if exists beta_signups_email_length,
  drop constraint if exists beta_signups_full_name_length,
  drop constraint if exists beta_signups_profession_length,
  drop constraint if exists beta_signups_source_length;

alter table public.beta_signups
  add constraint beta_signups_email_length
    check (char_length(email) between 3 and 254),
  add constraint beta_signups_full_name_length
    check (full_name is null or char_length(full_name) <= 120),
  add constraint beta_signups_profession_length
    check (profession is null or char_length(profession) <= 120),
  add constraint beta_signups_source_length
    check (char_length(source) between 1 and 60);
