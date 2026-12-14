/**
 * Pure rules for the Friday open house email (see openHouseEmail.ts): the
 * weekend window, which open houses count, how they read, and which homes
 * make the email. Andy 2026-12-14.
 */

const ET = 'America/New_York'
export const MAX_HOMES = 12

export type OpenHouseEntry = {
  date?: string | null
  startTime?: string | null
  endTime?: string | null
  type?: string | null
  status?: string | null
}

/** Eastern date (YYYY-MM-DD) and weekday (0 = Sunday) of an instant. */
function easternDay(now: Date): { date: string; weekday: number } {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: ET }).format(now)
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay()
  return { date, weekday }
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Today (Eastern) through the coming Sunday. On Friday: Fri, Sat, Sun. */
export function weekendWindow(now: Date): { from: string; to: string } {
  const { date, weekday } = easternDay(now)
  return { from: date, to: addDays(date, (7 - weekday) % 7) }
}

/** Minutes after midnight Eastern from "13:00", "1:00 PM" or an ISO instant; null if absent. */
export function clockMinutes(raw: string | null | undefined): number | null {
  if (!raw) return null
  if (raw.includes('T')) {
    const t = new Date(raw)
    if (Number.isNaN(t.getTime())) return null
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: ET, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t)
    const h = Number(parts.find((p) => p.type === 'hour')?.value) % 24
    const m = Number(parts.find((p) => p.type === 'minute')?.value)
    return Number.isNaN(h) || Number.isNaN(m) ? null : h * 60 + m
  }
  const ampm = raw.match(/(\d{1,2})(?::(\d{2}))?\s*([AP])\.?M/i)
  if (ampm) {
    const h = (Number(ampm[1]) % 12) + (ampm[3]!.toUpperCase() === 'P' ? 12 : 0)
    return h * 60 + Number(ampm[2] || 0)
  }
  const colon = raw.match(/(\d{1,2}):(\d{2})/)
  return colon ? Number(colon[1]) * 60 + Number(colon[2]) : null
}

function clockLabel(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  const h12 = h % 12 || 12
  return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export type WeekendOpenHouse = { date: string; start: number | null; end: number | null; label: string }

/**
 * This weekend's in-person open houses, soonest first: inside the window,
 * not virtual, status Active (or none), not already over today.
 */
export function weekendOpenHouses(
  openHouse: Record<string, OpenHouseEntry> | OpenHouseEntry[] | null | undefined,
  window: { from: string; to: string },
  now: Date,
): WeekendOpenHouse[] {
  if (!openHouse) return []
  const today = easternDay(now).date
  const nowMin = clockMinutes(now.toISOString())
  const out: WeekendOpenHouse[] = []
  for (const e of Object.values(openHouse)) {
    if (!e?.date) continue
    // Repliers keeps old entries with status "Deleted": only active, in-person ones count.
    if (/virtual/i.test(e.type ?? '')) continue
    if (e.status && !/^active$/i.test(e.status.trim())) continue
    const date = e.date.slice(0, 10)
    if (date < window.from || date > window.to) continue
    const start = clockMinutes(e.startTime ?? (e.date.includes('T') ? e.date : null))
    const end = clockMinutes(e.endTime)
    if (date === today && end !== null && nowMin !== null && end <= nowMin) continue
    const d = new Date(`${date}T12:00:00Z`)
    const day = `${WEEKDAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
    const time = start !== null ? (end !== null ? `${clockLabel(start)} – ${clockLabel(end)}` : clockLabel(start)) : ''
    out.push({ date, start, end, label: time ? `${day} · ${time}` : day })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? 0) - (b.start ?? 0))
}

/**
 * Homes for one buyer's email: their saved homes first, then search matches,
 * no home twice, at most MAX_HOMES. Each list should already be soonest first.
 */
export function pickHomes<T extends { mlsNumber: string }>(
  saved: T[],
  matches: T[],
  max = MAX_HOMES,
): { saved: T[]; matches: T[]; more: number } {
  const seen = new Set<string>()
  const keep = (list: T[]) =>
    list.filter((h) => {
      if (seen.has(h.mlsNumber)) return false
      seen.add(h.mlsNumber)
      return true
    })
  const s = keep(saved)
  const m = keep(matches)
  const savedOut = s.slice(0, max)
  const matchesOut = m.slice(0, Math.max(0, max - savedOut.length))
  return { saved: savedOut, matches: matchesOut, more: s.length + m.length - savedOut.length - matchesOut.length }
}

export function openHouseSubject(count: number, hasSaved: boolean): string {
  if (hasSaved) return count === 1 ? 'A home you saved is open this weekend' : `${count} open houses for you this weekend, including homes you saved`
  return count === 1 ? '1 open house this weekend matches your search' : `${count} open houses this weekend match your search`
}
