import 'server-only'

import * as Sentry from '@sentry/nextjs'
import { setErrorReporter } from '@/lib/log'

// Bridges the app's structured logging into the error monitor: every
// logError call — including handled failures that never reach
// onRequestError, like a dead cron run or a failed webhook delivery —
// becomes a Sentry event. Unhandled errors are captured by the SDK itself.
//
// Called once per server instance from instrumentation.ts register().
// No-op without NEXT_PUBLIC_SENTRY_DSN, and the reporter itself is wrapped
// so a monitoring outage can never break a request.
export function initErrorReporting(): void {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return

  setErrorReporter((event, context) => {
    const { error, ...rest } = context ?? {}
    if (error instanceof Error) {
      Sentry.captureException(error, { extra: { event, ...rest } })
    } else {
      Sentry.captureMessage(`[worksprout] ${event}`, {
        level: 'error',
        extra: rest,
      })
    }
  })
}
