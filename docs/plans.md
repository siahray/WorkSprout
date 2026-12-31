# Plans & entitlements

Billing isn't built yet (Paddle is the chosen provider), so this document +
`lib/plans.ts` are the contract: names, prices, feature gates, and limits.
Everything here is a proposal pending your sign-off — adjust before launch,
then enforce via `lib/plans.ts` lookups, never scattered conditionals.

## Tiers

| | **Sprout** — Free | **Seedling** — Pro | **Sapling** — Plus | **Tree** — Premium |
|---|---|---|---|---|
| Price (USD/mo) | $0 | $12 | $29 | $79 |
| Price (USD/yr) | — | $120 | $290 | $790 (~2 months free) |
| Trial | — | 14 days on paid tiers | 14 days | 14 days |

Naming follows the growth metaphor: each tier is the same plant, bigger.

## Feature access

| Feature | Sprout | Seedling | Sapling | Tree |
|---|:-:|:-:|:-:|:-:|
| Dashboard | ✓ | ✓ | ✓ | ✓ |
| Clients | 3 max | ∞ | ∞ | ∞ |
| Projects | 3 active | ∞ | ∞ | ∞ |
| Tasks / Focus board | ✓ | ✓ | ✓ | ✓ |
| Time tracking (timer + manual) | ✓ | ✓ | ✓ | ✓ |
| Notes | ✓ | ✓ | ✓ | ✓ |
| Invoices | 10 total | ∞ | ∞ | ∞ |
| Quotations | — | ✓ | ✓ | ✓ |
| Expenses | ✓ | ✓ | ✓ | ✓ |
| Client portal | — | ✓ | ✓ | ✓ |
| Payment claims & methods | — | ✓ | ✓ | ✓ |
| Recurring invoices / expenses | — | ✓ | ✓ | ✓ |
| Service rates (rate card) | — | ✓ | ✓ | ✓ |
| Project templates | — | ✓ | ✓ | ✓ |
| Multi-currency + FX conversion | — | ✓ | ✓ | ✓ |
| Inbox (WorkSprout email address) | — | ✓ | ✓ | ✓ |
| Calendar feed | ✓ | ✓ | ✓ | ✓ |
| Notifications & automations | basic | ✓ | ✓ | ✓ |
| Reports | basic | ✓ | ✓ | ✓ |
| API keys + REST API | — | — | ✓ | ✓ |
| Webhooks (outbound) | — | — | ✓ | ✓ |
| AI features (summaries, triage) | — | — | ✓ | ✓ |
| Priority support | — | — | ✓ | ✓ |
| Dedicated support / early access | — | — | — | ✓ |
| Seats | 1 | 1 | 1 | up to 3 |

## Rationale

- **Sprout** is a real tool, not a demo — a freelancer can run a small client
  book on it forever. The caps (3 clients, 3 projects, 10 invoices) are the
  upgrade pressure; time tracking and notes are free because they're the
  habit-forming daily loop.
- **Seedling** is the "actual freelancer plan" — everything needed to bill,
  get paid (portal + claims), and look professional (quotations, portal,
  recurring). This is where most revenue should land.
- **Sapling** gates the *integrator* features — API, webhooks, AI. Agencies
  and technical freelancers pay for these; they cost us the most to run.
- **Tree** is for power users/agencies: seats, priority + dedicated support,
  early access. Price is anchored high; few will buy it at launch, and that's
  fine — it makes Sapling look reasonable.

## Open questions before launch

- [ ] Prices — USD anchors above; PHP pricing for the PH market? (Paddle
      payouts are USD either way; localized pricing is a Paddle feature.)
- [ ] Sprout invoice cap — 10 total is tight; 10/month alternative?
- [ ] Does Sprout get the client portal read-only? (Currently gated to
      Seedling+ — portal is a strong "aha" feature, could argue either way.)
- [ ] Team seats on Tree — **backlog** (see `docs/team-workspaces.md`).
      Multi-user is a large authz project; revisit only when billing ships
      AND a paying customer asks. Until then Tree = all features + priority
      support + higher limits.
- [ ] Grandfathering — beta users keep free access how long? Suggest: beta
      ends → 60 days free Seedling, then choose.

## Enforcement plan (when billing ships)

1. `profiles.plan` column (or `subscriptions` table keyed to Paddle IDs)
2. Server-side `requirePlan('sapling')` helper in `lib/plans.ts` — checked in
   server actions/layouts, never trusted from the client
3. UI: locked features show an upgrade prompt, not a hidden menu item
4. Limits enforced at write time (count queries), not just UI
