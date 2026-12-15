'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// On desktop the back control lives in the app topbar (next to notifications);
// on mobile PageHeader shows its own copy above the title. The target element
// is rendered by AppShell.
export function HeaderBackPortal({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null)

  useEffect(() => {
    // The topbar target only exists in the DOM after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTarget(document.getElementById('app-header-back'))
  }, [])

  return target ? createPortal(children, target) : null
}
