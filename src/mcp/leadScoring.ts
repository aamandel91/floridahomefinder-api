/**
 * Pure helpers for the MCP lead tools (unit tested in leadScoring.test.ts).
 */

/** How much each website event says "this buyer is serious" (hot_leads). */
export const HOT_EVENT_WEIGHTS: Record<string, number> = {
  'lead.tour_request': 10,
  'lead.contact_agent': 8,
  'lead.home_value_request': 6,
  'lead.saved_search_created': 5,
  'lead.repeat_view': 4,
  'lead.favorite': 4,
  'lead.share': 3,
  'lead.email_click': 3,
  'lead.saved_search_updated': 2,
  'lead.created': 2,
  'lead.login': 1,
  'lead.email_open': 1,
  'lead.property_view': 1,
}

export type HotEvent = {
  kind: string
  occurredAt: string
  site?: string
  data?: {
    lead?: { email?: string; name?: string; phone?: string }
    property?: { mlsNumber?: string; address?: string; price?: number; url?: string }
  }
}

export type HotLead = {
  email: string
  name?: string
  phone?: string
  site: string
  score: number
  lastAt: string
  counts: Record<string, number>
  homes: Array<{ mlsNumber?: string; address?: string; price?: number; url?: string; kinds: string[] }>
  why: string
}

const LABEL: Record<string, string> = {
  'lead.tour_request': 'tour request',
  'lead.contact_agent': 'contacted an agent',
  'lead.home_value_request': 'home value request',
  'lead.saved_search_created': 'new saved search',
  'lead.repeat_view': 'repeat view',
  'lead.favorite': 'favorite',
  'lead.share': 'share',
  'lead.email_click': 'email click',
  'lead.saved_search_updated': 'search edit',
  'lead.created': 'new sign-up',
  'lead.login': 'login',
  'lead.email_open': 'email open',
  'lead.property_view': 'view',
}

/**
 * Groups events by lead and scores them. A kind counts at most 5 times per
 * lead so 40 page views never outrank one tour request. Newest wins ties.
 */
export function scoreHotLeads(events: HotEvent[], defaultSite: string): HotLead[] {
  const byEmail = new Map<string, HotLead & { homeMap: Map<string, HotLead['homes'][number]> }>()
  for (const e of events) {
    const email = e.data?.lead?.email?.trim().toLowerCase()
    if (!email || !(e.kind in HOT_EVENT_WEIGHTS)) continue
    let lead = byEmail.get(email)
    if (!lead) {
      lead = { email, site: e.site || defaultSite, score: 0, lastAt: e.occurredAt, counts: {}, homes: [], why: '', homeMap: new Map() }
      byEmail.set(email, lead)
    }
    if (e.data?.lead?.name && !lead.name) lead.name = e.data.lead.name
    if (e.data?.lead?.phone && !lead.phone) lead.phone = e.data.lead.phone
    if (e.occurredAt > lead.lastAt) lead.lastAt = e.occurredAt
    const n = (lead.counts[e.kind] ?? 0) + 1
    lead.counts[e.kind] = n
    if (n <= 5) lead.score += HOT_EVENT_WEIGHTS[e.kind]!
    const p = e.data?.property
    const key = p?.mlsNumber || p?.address
    if (p && key) {
      let home = lead.homeMap.get(key)
      if (!home) lead.homeMap.set(key, (home = { ...p, kinds: [] }))
      if (!home.kinds.includes(e.kind)) home.kinds.push(e.kind)
    }
  }
  return [...byEmail.values()]
    .map(({ homeMap, ...lead }) => ({
      ...lead,
      homes: [...homeMap.values()]
        .sort((a, b) => weightOf(b.kinds) - weightOf(a.kinds))
        .slice(0, 5),
      why: Object.entries(lead.counts)
        .sort((a, b) => HOT_EVENT_WEIGHTS[b[0]]! - HOT_EVENT_WEIGHTS[a[0]]!)
        .map(([k, n]) => (n > 1 ? `${LABEL[k] ?? k} x${n}` : LABEL[k] ?? k))
        .join(', '),
    }))
    .sort((a, b) => b.score - a.score || (a.lastAt < b.lastAt ? 1 : -1))
}

function weightOf(kinds: string[]): number {
  return kinds.reduce((sum, k) => sum + (HOT_EVENT_WEIGHTS[k] ?? 0), 0)
}

/** Most viewed ZIPs, most first. */
export function topCounts(values: Array<string | undefined>, max = 5): Array<{ value: string; count: number }> {
  const counts = new Map<string, number>()
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([value, count]) => ({ value, count }))
}

export function daysAgo(at: Date | string | undefined, now: Date): number | null {
  if (!at) return null
  const t = new Date(at).getTime()
  if (Number.isNaN(t)) return null
  return Math.max(0, Math.floor((now.getTime() - t) / 86_400_000))
}

/** The few lines an agent reads first on lead_story. */
export function storyHeadline(input: {
  name?: string
  email: string
  views30: number
  favorites: number
  activeSearches: number
  lastActivityAt?: Date
  lastContactAt?: string
  stage?: string
  agent?: string
  topZips: Array<{ value: string; count: number }>
  priceBand?: { low: number; high: number }
  now: Date
}): string[] {
  const lines: string[] = []
  const who = input.name ? `${input.name} (${input.email})` : input.email
  const active = daysAgo(input.lastActivityAt, input.now)
  lines.push(
    `${who}: ${active === null ? 'no site activity on record' : active === 0 ? 'active on the site today' : `last on the site ${active} day${active === 1 ? '' : 's'} ago`}.`,
  )
  lines.push(
    `${input.views30} home view${input.views30 === 1 ? '' : 's'} in 30 days, ${input.favorites} saved home${input.favorites === 1 ? '' : 's'}, ${input.activeSearches} active saved search${input.activeSearches === 1 ? '' : 'es'}.`,
  )
  if (input.topZips.length) {
    const zips = input.topZips.map((z) => `${z.value} (${z.count})`).join(', ')
    const band = input.priceBand
      ? `, mostly $${Math.round(input.priceBand.low / 1000)}K to $${Math.round(input.priceBand.high / 1000)}K`
      : ''
    lines.push(`Looking in ${zips}${band}.`)
  }
  const touched = daysAgo(input.lastContactAt, input.now)
  const crm = [input.stage && `stage ${input.stage}`, input.agent && `agent ${input.agent}`].filter(Boolean).join(', ')
  lines.push(
    `${crm ? `SureSend: ${crm}. ` : ''}${touched === null ? 'No call, text or agent email on record.' : `Last call, text or agent email ${touched} day${touched === 1 ? '' : 's'} ago.`}`,
  )
  return lines
}

/** 25th to 75th percentile of prices (what the buyer mostly looks at). */
export function priceBand(prices: number[]): { low: number; high: number } | undefined {
  const p = prices.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b)
  if (p.length < 3) return undefined
  const at = (q: number) => p[Math.min(p.length - 1, Math.max(0, Math.round(q * (p.length - 1))))]!
  return { low: at(0.25), high: at(0.75) }
}
