import * as Sentry from '@sentry/nextjs'

// Error monitoring is fully env-gated: with no NEXT_PUBLIC_SENTRY_DSN this
// file is a no-op and the app behaves exactly as before. Tracing stays off —
// for beta we want error alerting, not performance quota spend.
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    tracesSampleRate: 0,
  })
}
