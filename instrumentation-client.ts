import * as Sentry from '@sentry/nextjs'

// Browser-side error capture. Same env gate as the server configs: no DSN,
// no initialization, no network calls.
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    tracesSampleRate: 0,
  })
}
