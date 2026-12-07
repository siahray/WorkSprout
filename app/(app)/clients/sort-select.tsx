'use client'

import { input } from '@/lib/ui'

export function ClientSortSelect({
  value,
  archived,
  q,
}: {
  value: 'default' | 'name' | 'latest'
  archived: boolean
  q: string
}) {
  return (
    <form method="get" action="/clients">
      {archived && <input type="hidden" name="archived" value="1" />}
      {q && <input type="hidden" name="q" value={q} />}
      <label htmlFor="client-sort" className="sr-only">
        Sort clients
      </label>
      <select
        id="client-sort"
        name="sort"
        defaultValue={value}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className={`${input} w-auto! py-2.5`}
      >
        <option value="default">Default (Oldest First)</option>
        <option value="name">Name</option>
        <option value="latest">Latest to Oldest</option>
      </select>
    </form>
  )
}
