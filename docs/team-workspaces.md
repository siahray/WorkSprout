# Team workspaces (seats) — build plan

Status: **BACKLOG — deferred until billing ships and a customer asks.**
This is the largest authz change the product has faced: today every row is
owned by exactly one `user_id` and every RLS policy is `auth.uid() =
user_id`. This plan gets to "up to 3 seats on Tree" without rewriting the
data model. Kept on file so the design work isn't lost; do not start
phases until the trigger conditions below are met.

## The core decision: member-of-owner, not shared workspace_id

Two ways to do multi-user:

- **A. `workspace_id` on every table** — proper org model. Every business
  table gets a new column, every RLS policy rewritten, every query in the
  app touched *twice* (read path + write path). Weeks of work, high risk,
  and buys isolation we don't need at 3 seats.
- **B. Members act inside the owner's workspace** — data keeps `user_id =
  owner_id` forever. A member is just another login that resolves to the
  owner's id for data access. The data model doesn't change *at all*; only
  the authz layer and a resolution helper are new.

**We pick B.** A member's own account stays a valid solo workspace (they
can leave and keep their empty shell, or we later add a workspace switcher
— see Open questions). "Seats" = active rows in `workspace_members`.

## Schema (one new table + one helper function)

```sql
create table public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  status text not null default 'invited'
    check (status in ('invited','active','removed')),
  invited_email text,
  created_at timestamptz not null default now(),
  unique (owner_id, member_id)
);
```

- `owner_id` — whose workspace is shared (their `user_id` on all data)
- `member_id` — the invited user's `profiles.id`
- `status`: `invited` (email sent, not accepted) → `active` → `removed`
  (soft — preserves audit; unique constraint means re-invite reactivates)

```sql
-- security definer: "which owner workspaces does this user actively belong to"
create function public.active_member_owner(p_member uuid)
returns setof uuid ... -- member_id = p_member and status = 'active'
```

RLS policies change from `auth.uid() = user_id` to:

```sql
user_id = auth.uid()
  or user_id in (select public.active_member_owner(auth.uid()))
```

…applied across ~30 policies. Mechanical but must be exhaustive — a missed
policy is either a leak (member sees nothing) or an over-grant. This is the
risky part; it gets a dedicated migration + pgTAP tests per table group.

## App-layer resolution

New `lib/workspace.ts`:

```ts
type Workspace = { id: string; role: 'owner' | 'admin' | 'member'; isMember: boolean }
resolveWorkspace(supabase, userId): Promise<Workspace>
```

- Member of exactly one workspace (v1 constraint) → returns owner's id
- Not a member → returns own id, role `owner`
- Cached per request via React `cache()` — one indexed lookup per page,
  not per query

Then the sweep: every `.eq('user_id', claims.sub)` for *data* reads/writes
switches to `workspace.id`. Mechanical but wide — `claims.sub` remains
correct for *identity* (who am I, audit fields, `created_by`-style columns
if any). Notifications keep `user_id = workspace.id` so the whole workspace
shares one bell.

## Roles (v1: keep it to two effective levels)

| Capability | owner | member |
|---|---|---|
| All business data (clients→invoices→reports) | ✓ | ✓ |
| Settings: business details, invoice defaults | ✓ | ✗ |
| Danger zone (delete account/workspace) | ✓ | ✗ |
| Manage members (invite/remove/roles) | ✓ | ✗ |
| Billing/subscription | ✓ | ✗ |
| API keys, webhooks | ✓ | ✗ (keys are account-level secrets) |
| Inbox address, calendar token | read-only | read-only |

`admin` role exists in the enum for later (e.g. "can manage members but not
billing") — v1 UI only offers owner/member.

## Flows

**Invite:** Settings → Workspace → enter email → `workspace_members` row
(`invited`) + email via Resend. If the email has no account, they sign up
normally first (their own empty workspace) then accept.

**Accept:** notification/email link → `/workspace/accept` → row →
`active`. Member's next login resolves to owner workspace. Their personal
workspace becomes inaccessible *while active* — acceptable v1 (they can be
removed to get it back).

**Remove:** owner removes → `status='removed'` → access ends on next
request (RLS is evaluated per query — instant, no session juggling).

**Leave:** member removes self → same as remove, `member_id` side.

## Billing

- Tree tier includes up to 3 `active` seats; seat count = billing quantity
  or flat tier entitlement (decide with Paddle — flat "up to 3" is simpler)
- Enforce at invite/accept time: `count(active) >= PLAN_LIMITS.tree.seats`
  → block with upgrade prompt
- Member's own subscription stays theirs — they're just *also* a member.
  (Two subscriptions can coexist; data access follows membership.)

## Build phases

1. **Schema + authz (dark launch)** — table, helper function, RLS policy
   migration, pgTAP tests proving member-can-read/owner-only-write rules.
   No UI; zero user-facing change.
2. **Resolver + sweep** — `lib/workspace.ts`, mechanical `user_id` →
   `workspace.id` conversion across app code, tests green. Still dark —
   no members exist yet so behavior is identical.
3. **Member management UI** — settings section, invite/accept/remove,
   role gates on sensitive actions. First user-visible piece; gate the
   whole feature behind Tree plan check.
4. **Billing wiring** — seat counting, Paddle quantity/entitlement,
   upgrade prompts.
5. **Polish** — member display names in UI ("acting as member of X"),
   notification attribution, audit fields if wanted.

## Edge cases to decide

- **Owner deletes account** → `on delete cascade` wipes memberships; all
  workspace data already cascades via profiles delete. Members keep their
  own (empty) accounts.
- **Member leaves** → `removed`; if they had created data it's the owner's
  data (correct — it's the owner's workspace).
- **Ownership transfer** (owner wants out, member takes over) — v2;
  would need `owner_id` reassignment + plan migration.
- **Member's own data** while active — inaccessible. v2 workspace switcher
  if users ask.
- **Two members of the same workspace both online** — fine; all writes
  attribute to workspace, `updated_by`-style audit is v2.
- **API/cron jobs** — run as service role scoped by row `user_id` =
  owner; unaffected by membership. Webhook endpoints belong to owner.
- **Inbox address / portal codes** — per owner, unchanged.

## Effort estimate

Phase 1–2 are the bulk (RLS migration + app sweep, ~1–2 weeks careful
work). Phase 3 is a normal feature (~3–4 days). Phases 4–5 depend on
billing existing. Do NOT start until billing ships — seats without plans
to gate them is free multi-user for everyone.
