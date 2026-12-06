'use client'

import { useEffect } from 'react'

// Writing task reminders is a server action so the page render itself stays
// read-only. The action dedupes, so a second mount is a no-op.
export function DueSoonReminders({ action }: { action: () => Promise<void> }) {
  useEffect(() => {
    void action()
  }, [action])

  return null
}
