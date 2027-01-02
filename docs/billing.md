# Billing — Paddle setup & operations

WorkSprout bills through **Paddle** (Merchant of Record — they handle sales tax,
VAT, invoicing, and payouts). Code lives in `lib/paddle*.ts`,
`app/api/webhooks/paddle/`, and `app/(app)/settings/billing/`.

## Paddle dashboard checklist (one-time)

1. **Products & prices** — create three products matching the plan tiers, each
   with a **monthly recurring price** and a **14-day free trial**:
   - Seedling — $12/mo (`pri_...`)
   - Sapling — $29/mo (`pri_...`)
   - Tree — $79/mo (`pri_...`)

   Trial is a *price* attribute: on each price set `trial_period` = 14 days,
   `requires_payment_method` = true (free trial, card up front). In the
   dashboard this is the "Trial period" section of the price editor. Trials
   only apply to recurring prices.

2. **API key** — Paddle → Developer tools → Authentication → create a secret
   key (use a **sandbox** key first, live key at launch).

3. **Client-side token** — Paddle → My account → Settings → Authentication →
   create a client-side token (powers Paddle.js checkout).

4. **Notification destination** — Paddle → Events → Notifications → New
   destination:
   - URL: `https://worksprout.app/api/webhooks/paddle`
   - Events: subscribe to **all `subscription.*`** events (created, updated,
     canceled, paused, resumed, past_due, trialing, activated)
   - Copy the destination **secret key** — that's `PADDLE_WEBHOOK_SECRET`.

5. **Checkout domain approval** — Paddle → Checkout → Checkout settings →
   approve `worksprout.app` as a domain (required before live checkout works).

## Environment variables

| Var | Where | Notes |
|---|---|---|
| `PADDLE_API_KEY` | Vercel + `.env.local` | Secret API key |
| `PADDLE_WEBHOOK_SECRET` | Vercel + `.env.local` | Per-notification-destination secret |
| `PADDLE_ENV` | Vercel + `.env.local` | `sandbox` (default) or `live` |
| `PADDLE_PRICE_SEEDLING` / `_SAPLING` / `_TREE` | Vercel + `.env.local` | `pri_...` ids from step 1 |
| `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN` | Vercel + `.env.local` | Client-side token for Paddle.js |

Until all of these are set, `paddleConfigured()` is false: the billing page
shows plans as "coming soon" and checkout/portal actions return a friendly
error. Webhook returns 503 if hit without its secret.

## How it works

- **Checkout**: Plan & Billing → choose plan → server action creates a Paddle
  transaction with `custom_data.user_id` → Paddle.js overlay opens → customer
  pays (or starts the 14-day trial).
- **Activation**: Paddle fires `subscription.*` webhooks →
  `/api/webhooks/paddle` verifies the `Paddle-Signature` HMAC, maps the price id
  back to a plan, and upserts `subscriptions` on `paddle_subscription_id`.
  `custom_data.user_id` (copied transaction → subscription by Paddle) links it
  to the account.
- **Entitlement**: `resolvePlan()` in `lib/plans.ts` returns the subscription's
  plan while status is `trialing`/`active`/`past_due`; otherwise it falls back
  to `profiles.plan` (base entitlement).
- **Management**: "Manage billing" mints a Paddle customer-portal session —
  customers update cards, download invoices, and change/cancel plans on
  Paddle's hosted portal.

## Operational notes

- **Sandbox first**: set `PADDLE_ENV=sandbox` + sandbox keys/prices and run a
  full checkout in test mode before flipping to live.
- **Price changes**: if a Paddle price is recreated, update the
  `PADDLE_PRICE_*` env var — the webhook maps prices → plans through these vars,
  so an unmapped price logs `unknown price id` and skips the row.
- **Downgrades/cancellations**: Paddle keeps `status=active` with
  `scheduled_change.action=cancel` until period end — the row stores
  `cancel_at_period_end` so the UI can say "ends on …". `subscription.canceled`
  arrives when it actually ends and drops the user to their base plan.
- **Dunning**: `past_due` stays entitled (Paddle retries the card); only
  `paused`/`canceled` lose access.
- **Launch flip**: when paid billing goes live, flip `profiles.plan` default
  from `tree` to `sprout` and decide beta grandfathering (docs/plans.md open
  questions). Existing `tree` rows keep full access until changed.
