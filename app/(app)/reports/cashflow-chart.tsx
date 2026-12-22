'use client'

import { useState, type ReactNode } from 'react'
import { money } from '@/lib/format'
import { card, focus } from '@/lib/ui'

export type CashflowPoint = {
  key: string
  label: string
  shortLabel: string
  income: number
  expenses: number
  net: number
}

function compactAxis(value: number, currency: string): string {
  const symbol = money(0, currency).replace(/[\d.,\s-]/g, '') || ''
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}${symbol}${(abs / 1_000_000).toFixed(1)}M`
  if (abs >= 1_000) return `${sign}${symbol}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`
  return `${sign}${symbol}${Math.round(abs)}`
}

export function CashflowSection({
  points,
  currency,
  tableView,
}: {
  points: CashflowPoint[]
  currency: string
  tableView: ReactNode
}) {
  const [mode, setMode] = useState<'graph' | 'table'>('table')
  const [hovered, setHovered] = useState<number | null>(null)

  const maxVal = Math.max(
    1,
    ...points.flatMap((p) => [p.income, p.expenses, Math.abs(p.net)]),
  )

  const width = 760
  const height = 270
  const padLeft = 64
  const padRight = 20
  const padTop = 20
  const padBottom = 38
  const innerW = width - padLeft - padRight
  const innerH = height - padTop - padBottom
  const count = Math.max(1, points.length)
  const slotW = innerW / count
  const barW = Math.min(26, Math.max(8, slotW * 0.28))
  const barGap = 4

  const yFor = (val: number) => padTop + innerH - (Math.max(0, val) / maxVal) * innerH
  const ticks = [0, 0.25, 0.5, 0.75, 1]

  const netLinePoints = points
    .map((p, i) => {
      const cx = padLeft + slotW * i + slotW / 2
      const cy = padTop + innerH - (Math.max(0, p.net) / maxVal) * innerH
      return `${cx},${cy}`
    })
    .join(' ')

  const activePoint = hovered !== null ? points[hovered] ?? null : null

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {mode === 'graph' ? (
          <div className="flex flex-wrap items-center gap-4 text-xs text-ink-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-sprout" aria-hidden="true" />
              Money in
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-mango" aria-hidden="true" />
              Money out
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 rounded-full bg-ink" aria-hidden="true" />
              Net (positive)
            </span>
          </div>
        ) : (
          <div />
        )}

        <div
          role="group"
          aria-label="Cash flow view"
          className="inline-flex rounded-control border border-line bg-panel p-0.5 shadow-2xs"
        >
          <button
            type="button"
            onClick={() => setMode('table')}
            aria-pressed={mode === 'table'}
            className={`inline-flex items-center gap-1.5 rounded-[7px] px-2.5 py-1 text-xs font-semibold transition-colors ${focus} ${
              mode === 'table' ? 'bg-ink text-white shadow-xs' : 'text-ink-2 hover:text-ink'
            }`}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 10h18M3 16h18M8 4v16" />
              <rect width="18" height="16" x="3" y="4" rx="2" />
            </svg>
            Table
          </button>
          <button
            type="button"
            onClick={() => setMode('graph')}
            aria-pressed={mode === 'graph'}
            className={`inline-flex items-center gap-1.5 rounded-[7px] px-2.5 py-1 text-xs font-semibold transition-colors ${focus} ${
              mode === 'graph' ? 'bg-ink text-white shadow-xs' : 'text-ink-2 hover:text-ink'
            }`}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 3v18h18" />
              <rect width="4" height="7" x="7" y="10" rx="1" />
              <rect width="4" height="12" x="15" y="5" rx="1" />
            </svg>
            Graph
          </button>
        </div>
      </div>

      {mode === 'table' ? (
        tableView
      ) : (
        <div className={`${card} p-5`}>
          {activePoint ? (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-canvas px-3.5 py-2 text-xs">
              <span className="font-semibold text-ink">{activePoint.label}</span>
              <div className="flex flex-wrap items-center gap-4 tabular-nums">
                <span className="text-sprout-deep">
                  In: <strong>{money(activePoint.income, currency)}</strong>
                </span>
                <span className="text-mango-deep">
                  Out: <strong>{money(activePoint.expenses, currency)}</strong>
                </span>
                <span className={activePoint.net < 0 ? 'text-danger' : 'text-ink'}>
                  Net: <strong>{money(activePoint.net, currency)}</strong>
                </span>
              </div>
            </div>
          ) : (
            <div className="mb-3 flex items-center justify-between rounded-control border border-transparent px-3.5 py-2 text-xs text-ink-3">
              <span>Hover any month to inspect exact amounts.</span>
            </div>
          )}

          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label="Monthly cash flow bar chart"
              className="h-auto w-full min-w-[540px]"
              onMouseLeave={() => setHovered(null)}
            >
              {ticks.map((t) => {
                const val = maxVal * t
                const y = padTop + innerH - t * innerH
                return (
                  <g key={t}>
                    <line
                      x1={padLeft}
                      x2={width - padRight}
                      y1={y}
                      y2={y}
                      stroke="#dce4e0"
                      strokeDasharray={t === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padLeft - 8}
                      y={y + 4}
                      textAnchor="end"
                      fontSize="11"
                      fill="#57706a"
                    >
                      {compactAxis(val, currency)}
                    </text>
                  </g>
                )
              })}

              {points.map((p, i) => {
                const cx = padLeft + slotW * i + slotW / 2
                const inX = cx - barW - barGap / 2
                const outX = cx + barGap / 2
                const inY = yFor(p.income)
                const outY = yFor(p.expenses)
                const inH = Math.max(p.income > 0 ? 3 : 0, padTop + innerH - inY)
                const outH = Math.max(p.expenses > 0 ? 3 : 0, padTop + innerH - outY)
                const isHover = hovered === i

                return (
                  <g
                    key={p.key}
                    onMouseEnter={() => setHovered(i)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={padLeft + slotW * i + 2}
                      y={padTop}
                      width={Math.max(10, slotW - 4)}
                      height={innerH}
                      rx="6"
                      fill={isHover ? 'rgba(14, 47, 39, 0.04)' : 'transparent'}
                    />
                    <rect
                      x={inX}
                      y={padTop + innerH - inH}
                      width={barW}
                      height={inH}
                      rx="4"
                      fill="#2e9e6b"
                      opacity={hovered === null || isHover ? 1 : 0.65}
                    />
                    <rect
                      x={outX}
                      y={padTop + innerH - outH}
                      width={barW}
                      height={outH}
                      rx="4"
                      fill="#f4b63f"
                      opacity={hovered === null || isHover ? 1 : 0.65}
                    />
                    <text
                      x={cx}
                      y={height - 12}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight={isHover ? '700' : '500'}
                      fill={isHover ? '#0e2f27' : '#57706a'}
                    >
                      {p.shortLabel}
                    </text>
                  </g>
                )
              })}

              {points.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#0e2f27"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={netLinePoints}
                />
              )}
              {points.map((p, i) => {
                const cx = padLeft + slotW * i + slotW / 2
                const cy = padTop + innerH - (Math.max(0, p.net) / maxVal) * innerH
                return (
                  <circle
                    key={`dot:${p.key}`}
                    cx={cx}
                    cy={cy}
                    r={hovered === i ? 4.5 : 3}
                    fill="#0e2f27"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                )
              })}
            </svg>
          </div>
        </div>
      )}
    </div>
  )
}
