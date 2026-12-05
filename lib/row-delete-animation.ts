const activeAnimators = new WeakMap<HTMLTableRowElement, () => void>()

/**
 * Marks a table row as deleting and tracks sibling row positions so that when
 * React removes the row from its <tbody>, remaining rows glide smoothly into
 * place (FLIP) even if the server action finishes before the CSS collapse.
 */
export function startRowDeleteAnimation(row: HTMLTableRowElement | null | undefined) {
  if (!row || typeof window === 'undefined') return
  const tbody = row.parentElement
  if (!tbody) {
    row.setAttribute('data-deleting', 'true')
    return
  }

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    row.setAttribute('data-deleting', 'true')
    return
  }

  activeAnimators.get(row)?.()
  row.setAttribute('data-deleting', 'true')

  const positions = new Map<Element, number>()
  const snapshot = () => {
    positions.clear()
    for (const child of Array.from(tbody.children)) {
      if (child !== row) {
        positions.set(child, child.getBoundingClientRect().top)
      }
    }
  }
  snapshot()

  let rafId = 0
  const tick = () => {
    snapshot()
    rafId = window.requestAnimationFrame(tick)
  }
  rafId = window.requestAnimationFrame(tick)

  const cleanup = () => {
    window.cancelAnimationFrame(rafId)
    observer.disconnect()
    window.clearTimeout(timeoutId)
    activeAnimators.delete(row)
  }

  const observer = new MutationObserver((mutations) => {
    const removed = mutations.some((m) => Array.from(m.removedNodes).includes(row))
    if (!removed) return

    cleanup()

    const moved: HTMLElement[] = []
    for (const child of Array.from(tbody.children)) {
      if (!(child instanceof HTMLElement)) continue
      const prevTop = positions.get(child)
      if (prevTop === undefined) continue
      const delta = prevTop - child.getBoundingClientRect().top
      if (Math.abs(delta) < 1) continue

      child.style.transition = 'none'
      child.style.transform = `translateY(${delta}px)`
      moved.push(child)
    }

    if (moved.length === 0) return

    // Force layout so the inverted transform is committed before transitioning.
    tbody.getBoundingClientRect()

    for (const el of moved) {
      el.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
      el.style.transform = ''
      const onEnd = () => {
        el.style.transition = ''
        el.removeEventListener('transitionend', onEnd)
      }
      el.addEventListener('transitionend', onEnd)
    }
  })

  observer.observe(tbody, { childList: true })
  const timeoutId = window.setTimeout(cleanup, 10000)
  activeAnimators.set(row, cleanup)
}

export function cancelRowDeleteAnimation(row: HTMLTableRowElement | null | undefined) {
  if (!row) return
  activeAnimators.get(row)?.()
  row.removeAttribute('data-deleting')
}
