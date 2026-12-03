import { buildIcsFeed, type IcsInput } from '@/lib/ics'
import { siteUrl } from '@/lib/site'
import { createAdminClient } from '@/lib/supabase/admin'
import { logError } from '@/lib/log'
import { isUuid } from '@/lib/validation'

// Per-user calendar subscribe feed (Phase 6). The URL token IS the credential:
// profiles.calendar_token is a random uuid that is only ever shown in
// Settings, and regenerating or clearing it revokes every subscribed
// calendar at once. Read-only projection of `calls` — nothing here mutates.

export const dynamic = 'force-dynamic'

const MAX_EVENTS = 2000

type CallFeedRow = {
  id: string
  title: string
  scheduled_at: string
  duration_minutes: number | string
  location: string | null
  notes: string | null
  status: string
  public_token: string
  client: { name: string }[] | { name: string } | null
}

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!isUuid(token)) return new Response('Not found', { status: 404 })

  const supabase = createAdminClient()
  const { data: profile } = await supabase
    .from('profiles')
    .select('id')
    .eq('calendar_token', token)
    .maybeSingle()
  if (!profile) return new Response('Not found', { status: 404 })

  const { data: callsData, error } = await supabase
    .from('calls')
    .select('id, title, scheduled_at, duration_minutes, location, notes, status, public_token, client:clients(name)')
    .eq('user_id', profile.id)
    .order('scheduled_at', { ascending: true })
    .limit(MAX_EVENTS)

  if (error) {
    logError('calendar feed query failed', { error })
    return new Response('Could not build the calendar — please try again.', { status: 500 })
  }

  const base = await siteUrl()
  const events: IcsInput[] = ((callsData ?? []) as CallFeedRow[]).map((call) => {
    const client = Array.isArray(call.client) ? call.client[0] : call.client
    const start = new Date(call.scheduled_at)
    const duration = Number(call.duration_minutes) || 30
    const description = [client?.name ? `with ${client.name}` : null, call.notes]
      .filter(Boolean)
      .join('\n')

    return {
      uid: `${call.id}@worksprout.app`,
      title: call.title,
      description: description || null,
      start,
      end: new Date(start.getTime() + duration * 60_000),
      location: call.location,
      url: base ? `${base}/c/${call.public_token}` : null,
      status: call.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED',
    }
  })

  const ics = buildIcsFeed(events)
  return new Response(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="worksprout.ics"',
      // Feeds are polled on the client's schedule; a short private cache keeps
      // repeat polls cheap without serving stale cancellations for long.
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
