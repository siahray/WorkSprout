'use client'

import { useEffect } from 'react'

// Viewing a conversation clears its unread flag. The action revalidates
// /inbox so the list badge is gone on the way back.
export function MarkThreadRead({
  threadId,
  onRead,
}: {
  threadId: string
  onRead: (threadId: string) => Promise<void>
}) {
  useEffect(() => {
    void onRead(threadId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId])
  return null
}
