'use client'

import { useEffect, useRef, useState } from 'react'
import { hoursFromMinutes } from '@/lib/format'

type ParsedTarget =
  | { kind: 'hours'; minutes: number }
  | { kind: 'number'; prefix: string; suffix: string; amount: number; decimals: number }
  | null

const HOURS_RE = /^(\d+)h\s+(\d{1,2})m$/
const RATIO_RE = /^(-?\d[\d,]*)\s*(\/\s*-?\d[\d,]*)$/
// Matches single numeric values with optional prefix/suffix:
// "₱1,234.56", "-₱500.00", "$99.00", "3", "42%", "12 Days".
const NUMBER_RE = /^([^\d]*?)(-?\d[\d,]*(?:\.\d+)?)([^\d]*)$/

function parseDisplayValue(raw: string): ParsedTarget {
  const trimmed = raw.trim()
  if (!trimmed || trimmed === '—') return null

  const hoursMatch = HOURS_RE.exec(trimmed)
  if (hoursMatch) {
    const h = Number(hoursMatch[1])
    const m = Number(hoursMatch[2])
    if (Number.isFinite(h) && Number.isFinite(m)) {
      return { kind: 'hours', minutes: h * 60 + m }
    }
  }

  // Skip multi-currency sums like "₱100.00 + $50.00".
  if (trimmed.includes('+')) return null

  const ratioMatch = RATIO_RE.exec(trimmed)
  if (ratioMatch) {
    const amount = Number(ratioMatch[1].replace(/,/g, ''))
    if (Number.isFinite(amount)) {
      return { kind: 'number', prefix: '', suffix: ratioMatch[2], amount, decimals: 0 }
    }
  }

  const numMatch = NUMBER_RE.exec(trimmed)
  if (numMatch) {
    const [, rawPrefix, numStr, suffix] = numMatch
    const parsed = Number(numStr.replace(/,/g, ''))
    if (!Number.isFinite(parsed)) return null

    const leadingMinus = rawPrefix.startsWith('-')
    const prefix = leadingMinus ? rawPrefix.slice(1) : rawPrefix
    const amount = leadingMinus ? -Math.abs(parsed) : parsed
    const dotIndex = numStr.indexOf('.')
    const decimals = dotIndex === -1 ? 0 : numStr.length - dotIndex - 1

    return { kind: 'number', prefix, suffix, amount, decimals }
  }

  return null
}

function formatFrame(target: NonNullable<ParsedTarget>, current: number): string {
  if (target.kind === 'hours') {
    return hoursFromMinutes(Math.round(current))
  }
  const value = target.decimals === 0 ? Math.round(current) : current
  const neg = value < 0 ? '-' : ''
  const abs = Math.abs(value)
  const formatted = new Intl.NumberFormat('en-PH', {
    minimumFractionDigits: target.decimals,
    maximumFractionDigits: target.decimals,
  }).format(abs)
  return `${neg}${target.prefix}${formatted}${target.suffix}`
}

export function CountUpValue({
  value,
  durationMs = 650,
}: {
  value: string
  durationMs?: number
}) {
  const parsed = parseDisplayValue(value)
  const ref = useRef<HTMLSpanElement>(null)
  const [revealed, setRevealed] = useState(false)
  const [animated, setAnimated] = useState<string | null>(null)

  const targetNum = parsed ? (parsed.kind === 'hours' ? parsed.minutes : parsed.amount) : 0
  const shouldAnimate = Boolean(parsed && targetNum !== 0)

  useEffect(() => {
    const el = ref.current
    if (!el || !shouldAnimate || revealed) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setRevealed(true)
          observer.disconnect()
        }
      },
      { threshold: 0.15 },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [shouldAnimate, revealed])

  useEffect(() => {
    if (!parsed || targetNum === 0 || !revealed) return
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return
    }

    let rafId = 0
    const start = performance.now()

    const tick = (now: number) => {
      const elapsed = now - start
      const progress = Math.min(1, elapsed / durationMs)
      const eased = 1 - Math.pow(1 - progress, 3)

      if (progress >= 1) {
        setAnimated(value)
      } else {
        setAnimated(formatFrame(parsed, targetNum * eased))
        rafId = window.requestAnimationFrame(tick)
      }
    }

    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, value, durationMs])

  const output = !shouldAnimate ? value : (animated ?? formatFrame(parsed!, 0))

  return <span ref={ref}>{output}</span>
}
