// Project links: URLs a freelancer attaches to a project and shares with the
// client through the portal (live preview, staging, repo, design file).
// Only http(s) links are allowed — the portal renders them as plain anchors.

export type ProjectLink = {
  id: string
  label: string
  url: string
  created_at: string
}

const MAX_URL_LENGTH = 2000
const MAX_LABEL_LENGTH = 120

/** Returns a normalized https?:// URL, or null when the input isn't a safe web link. */
export function normalizeProjectLinkUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  return url.toString()
}

/** Display label: the user's text, else the URL's hostname. */
export function projectLinkLabel(label: string, url: string): string {
  const trimmed = label.trim().slice(0, MAX_LABEL_LENGTH)
  if (trimmed) return trimmed
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return 'Link'
  }
}
