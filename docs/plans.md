# Plans & entitlements

Billing isn't built yet (Paddle is the chosen provider), so this document +
`lib/plans.ts` are the contract: names, prices, feature gates, and limits.
Everything here is a proposal pending your sign-off — adjust before launch,
then enforce via `lib/plans.ts` lookups, never scattered conditionals.

## Tiers

Each tier has a theme — you're not buying "more of the same," you're buying
the next stage of running the business.

| | **Sprout** — Free | **Seedling** — Pro | **Sapling** — Plus | **Tree** — Premium |
|---|---|---|---|---|
| Price (USD/mo) | $0 | $12 | $29 | $79 |
| Price (USD/yr) | — | $120 | $290 | $790 (~2 months free) |
| Trial | — | 14 days | 14 days | 14 days |
| Theme | Try the core loop | **Get paid** | **Run the business** | **Integrate & scale** |

Naming follows the growth metaphor: each tier is the same plant, bigger.

## Feature access

| Feature | Sprout | Seedling | Sapling | Tree |
|---|:-:|:-:|:-:|:-:|
| Clients | 2 max | ∞ | ∞ | ∞ |
| Projects | 2 active | ∞ | ∞ | ∞ |
| Invoices | 5 total | ∞ | ∞ | ∞ |
| Quotations | — | ✓ | ✓ | ✓ |
| Client portal | — | ✓ | ✓ | ✓ |
| Payment claims & methods | — | ✓ | ✓ | ✓ |
| Recurring invoices / expenses | — | ✓ | ✓ | ✓ |
| Service rates (rate card) | — | ✓ | ✓ | ✓ |
| Project templates | — | ✓ | ✓ | ✓ |
| Time tracking, tasks, notes | ✓ | ✓ | ✓ | ✓ |
| Expenses | ✓ | ✓ | ✓ | ✓ |
| Calendar feed | ✓ | ✓ | ✓ | ✓ |
| Dashboard & notifications | basic | ✓ | ✓ | ✓ |
| Standard reminders | — | ✓ | ✓ | ✓ |
| Custom automation cadences | — | — | ✓ | ✓ |
| Multi-currency + FX conversion | — | — | ✓ | ✓ |
| Inbox (WorkSprout email) | — | — | ✓ | ✓ |
| AI features (summaries, triage) | — | — | ✓ | ✓ |
| Advanced reports | — | basic | ✓ | ✓ |
| API access + webhooks | — | — | — | ✓ |
| White-label client portal | — | — | — | ✓ |
| Priority support | — | — | ✓ | ✓ |
| Dedicated support / early access | — | — | — | ✓ |
| Seats | 1 | 1 | 1 | up to 3 (backlog) |

## Rationale

- **Sprout** proves the daily habit loop — timer, tasks, notes, expenses —
  with caps tight enough that a working freelancer outgrows it in weeks.
  No money features at all: no portal, no claims, no recurring.
- **Seedling** is the complete *get-paid* loop: professional documents
  (quotations, branded invoices), a portal clients actually use, payment
  collection, and recurring billing. Single currency — multi-currency is
  deliberately held back as an upgrade lever.
- **Sapling** is for freelancers running this as a real business: their own
  WorkSprout inbox address, automation cadences they control, AI summaries
  and inbox triage, FX conversion, real reports. This is the tier most
  established freelancers should land on.
- **Tree** is the integrator/agency tier: REST API, outbound webhooks,
  white-label portal, seats (when built), dedicated support. Everything
  that costs us marginal infrastructure or support time lives here.

## Open questions before launch

- [ ] Prices — USD anchors above; PHP pricing for the PH market? (Paddle
      payouts are USD either way; localized pricing is a Paddle feature.)
- [ ] Sprout caps — 2 clients / 5 invoices is aggressive; comfortable
      fallback is 3 clients / 10 invoices if conversion feels stingy.
- [ ] Does Sprout get the client portal read-only? (Gated to Seedling+ —
      portal is a strong "aha" feature, could argue either way.)
- [ ] Single currency on Seedling — is that too punishing for freelancers
      with one foreign client? (FX conversion is the Sapling hook.)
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
