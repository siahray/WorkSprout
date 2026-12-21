-- One-off: wipe all per-user business data, retain accounts.
-- Keeps auth.users, public.profiles, and platform tables
-- (admin_audit_log, admin_broadcasts, beta_signups, fx_rates).
-- Invoice_balances is a view over invoices/payments — nothing to delete.
begin;

-- Leaf / child tables first
delete from public.invoice_items;
delete from public.payments;
delete from public.payment_claims;
delete from public.payment_methods;
delete from public.project_revision_comments;
delete from public.project_revisions;
delete from public.project_links;
delete from public.subtasks;
delete from public.time_entries;
delete from public.tasks;
delete from public.phases;
delete from public.attachments;
delete from public.inbox_actions;
delete from public.inbox_messages;
delete from public.inbox_threads;
delete from public.webhook_deliveries;
delete from public.notes;
delete from public.note_folders;
delete from public.notifications;
delete from public.events;
delete from public.automation_runs;
delete from public.idempotency_keys;
delete from public.ai_usage_daily;

-- Domain tables
delete from public.expenses;
delete from public.recurring_invoices;
delete from public.service_rates;
delete from public.quotations;
delete from public.calls;
delete from public.todos;
delete from public.standups;
delete from public.project_templates;
delete from public.invoices;
delete from public.projects;
delete from public.clients;
delete from public.api_keys;
delete from public.webhook_endpoints;
delete from public.feedback;
delete from public.form_submissions;
delete from public.announcements;

commit;
