'use client'

import { useState } from 'react'
import { btnGhost, btnSecondary, input } from '@/lib/ui'
import { rateInclusions } from '@/lib/service-rates'

// Bulleted "what's included" editor — used by the rate card form and the
// project form. Rows post as one JSON array through the hidden `inclusions`
// field; the server re-validates the shape. Pass `value`/`onChange` to drive
// the rows externally (e.g. merging a rate card entry's inclusions); without
// them the editor owns its state, seeded by `initial`.
export function InclusionEditor({
  name = 'inclusions',
  initial = [],
  value,
  onChange,
  firstPlaceholder = 'e.g. 5 pages',
  nextPlaceholder = 'e.g. CMS access',
}: {
  name?: string
  initial?: unknown
  value?: string[]
  onChange?: (rows: string[]) => void
  firstPlaceholder?: string
  nextPlaceholder?: string
}) {
  const [inner, setInner] = useState<string[]>(() => rateInclusions(initial))
  const rows = value ?? inner

  const update = (next: string[] | ((list: string[]) => string[])) => {
    const resolved = typeof next === 'function' ? next(rows) : next
    if (onChange) onChange(resolved)
    else setInner(resolved)
  }

  const setRow = (index: number, text: string) =>
    update((list) => list.map((row, i) => (i === index ? text : row)))

  return (
    <div>
      <input
        type="hidden"
        name={name}
        value={JSON.stringify(rows.map((row) => row.trim()).filter(Boolean))}
      />
      <div className="space-y-2">
        {rows.map((row, index) => (
          <div key={index} className="flex items-center gap-2">
            <span className="w-4 shrink-0 text-center text-ink-3" aria-hidden>
              •
            </span>
            <input
              value={row}
              onChange={(event) => setRow(index, event.target.value)}
              placeholder={index === 0 ? firstPlaceholder : nextPlaceholder}
              className={input}
              aria-label={`Inclusion ${index + 1}`}
            />
            <button
              type="button"
              onClick={() => update((list) => list.filter((_, i) => i !== index))}
              className={`${btnGhost} shrink-0 px-2.5! py-1.5! text-xs`}
              aria-label={`Remove inclusion ${index + 1}`}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => update((list) => [...list, ''])}
          className={`${btnSecondary} text-xs`}
        >
          + Add inclusion
        </button>
      </div>
    </div>
  )
}
