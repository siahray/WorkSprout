import { CountUpValue } from '@/components/ui/count-up'
import { card } from '@/lib/ui'
import { display } from '@/lib/fonts'

export function FocusStat({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent: string }) {
  return (
    <div className={`${card} relative overflow-hidden p-5`}>
      <span className={`absolute inset-x-0 top-0 h-1 ${accent}`} aria-hidden="true" />
      <p className="text-meta font-medium text-ink-3">{label}</p>
      <p className={`${display.className} mt-2 text-[1.75rem] font-extrabold leading-none tabular-nums`}>
        <CountUpValue value={value} />
      </p>
      {hint && <p className="text-xs text-ink-3">{hint}</p>}
    </div>
  )
}
