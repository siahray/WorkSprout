import Link from 'next/link'
import { PageHeader } from '@/components/ui/page-header'
import { card, focus } from '@/lib/ui'
import { PLAN_LABELS, planAtLeast, type Feature, type Plan } from '@/lib/plans'
import { FEATURE_MINIMUMS } from '@/lib/plans'

// Rendered in place of a gated page when the workspace plan doesn't include
// the feature. During beta everyone resolves to 'tree' so this never shows;
// it exists so launch-day enforcement has a real UI, not a dead end.
export function UpgradePrompt({
  feature,
  title,
  plan,
}: {
  feature: Feature
  title: string
  plan: Plan
}) {
  const minimum = FEATURE_MINIMUMS[feature]
  const tiers = (Object.keys(PLAN_LABELS) as Plan[]).filter((p) => planAtLeast(p, minimum))

  return (
    <div>
      <PageHeader title={title} />
      <div className={`${card} mx-auto mt-10 max-w-lg p-8 text-center`}>
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-sprout-wash">
          <svg viewBox="0 0 24 24" className="h-6 w-6 text-sprout-deep" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="4" y="10" width="16" height="10" rx="2" />
            <path d="M8 10V7a4 4 0 0 1 8 0v3" />
          </svg>
        </div>
        <h2 className="mt-4 text-lg font-bold tracking-tight">{PLAN_LABELS[minimum]} feature</h2>
        <p className="mt-2 text-sm text-ink-2">
          {title} is included in {tiers.map((t) => PLAN_LABELS[t]).join(', ')}. Your current plan is{' '}
          {PLAN_LABELS[plan]}.
        </p>
        <p className="mt-4 text-meta">Paid plans launch soon — beta accounts keep full access.</p>
        <Link
          href="/settings"
          className={`mt-6 inline-flex items-center justify-center rounded-control border border-line-strong bg-panel px-4 py-2 text-small font-medium text-ink hover:bg-canvas ${focus}`}
        >
          View plans in Settings
        </Link>
      </div>
    </div>
  )
}
