'use client'

import { useRouter } from 'next/navigation'
import { btnSecondary, focus } from '@/lib/ui'

export function BackButton() {
  const router = useRouter()
  return (
    <button
      type="button"
      onClick={() => router.back()}
      className={`${btnSecondary} ${focus} print:hidden`}
    >
      ← Back
    </button>
  )
}
