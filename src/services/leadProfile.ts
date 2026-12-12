import { tenant } from '../config/tenant.config.js'
import { LeadFieldSyncModel } from '../models/LeadFieldSync.js'
import { LeadViewEventModel } from '../models/LeadViewEvent.js'
import { SavedSearchModel } from '../models/SavedSearch.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { listingUrl } from './leadActivity.js'

/**
 * Per-lead activity profile — the provider-neutral shape behind the
 * "FHF | ..." SureSend custom fields.
 *
 * Today the only source is FHF's own data (site_users, lead_view_events,
 * saved searches, lead_field_sync). If another provider (e.g. Ruuster) ever
 * feeds the same facts, it implements {@link LeadProfileSource} and the
 * SureSend field sync stays unchanged.
 */

export type LeadProfileLink = { label: string; url?: string; at?: Date }

export type LeadProfile = {
  email: string
  accountCreatedAt?: Date
  lastActivityAt?: Date
  lastActivityType?: string
  lastViewed?: LeadProfileLink
  /** Logged-in listing views kept in lead_view_events (180-day window). */
  totalViews: number
  favoritesCount: number
  lastFavorite?: LeadProfileLink
  savedSearchCount: number
  savedSearchLinks: string[]
  /** "On (daily)", "Off", or undefined when the lead has no saved searches. */
  emailAlerts?: string
  lastSearch?: LeadProfileLink & { location?: string }
  emailLastOpenedAt?: Date
  emailLastClickedAt?: Date
  lastTourRequest?: { label: string; at: Date }
}

export type LeadProfileSource = {
  name: string
  load(email: string): Promise<LeadProfile | null>
}

// ─── Pure builder (unit-tested) ─────────────────────────────────────────────

export type LeadProfileInput = {
  email: string
  accountCreatedAt?: Date
  favorites: Array<Record<string, unknown>>
  searchHistory: Array<Record<string, unknown>>
  totalViews: number
  savedSearches: Array<{
    id: string
    deliveryStatus?: string
    alertFrequency?: string
  }>
  state?: {
    lastActivityAt?: Date
    lastActivityType?: string
    emailLastOpenedAt?: Date
    emailLastClickedAt?: Date
    lastTourRequest?: { label: string; at: Date }
  } | null
}

export const SAVED_SEARCH_LINK_LIMIT = 5

function toDate(value: unknown): Date | undefined {
  if (value instanceof Date) return value
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? undefined : d
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function siteUrl(path: string): string {
  return `${tenant.brand.siteUrl.replace(/\/$/, '')}${path}`
}

function absoluteUrl(url: string | undefined): string | undefined {
  if (!url) return undefined
  if (/^https?:\/\//i.test(url)) return url
  return url.startsWith('/') ? siteUrl(url) : undefined
}

function formatPrice(price: unknown): string | undefined {
  const n = typeof price === 'number' ? price : Number(price)
  if (!Number.isFinite(n) || n <= 0) return undefined
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(n)
}

function latestBy<T>(items: T[], at: (item: T) => Date | undefined): T | undefined {
  let best: T | undefined
  let bestAt = -Infinity
  for (const item of items) {
    const t = at(item)?.getTime()
    if (t !== undefined && t > bestAt) {
      best = item
      bestAt = t
    }
  }
  return best
}

export function buildLeadProfile(input: LeadProfileInput): LeadProfile {
  const history = input.searchHistory.map((entry) => ({
    filters: (entry['filters'] || {}) as Record<string, unknown>,
    label: str(entry['label']),
    at: toDate(entry['timestamp']),
  }))

  const view = latestBy(
    history.filter((h) => h.filters['type'] === 'property_view'),
    (h) => h.at,
  )
  const lastViewed: LeadProfileLink | undefined = view
    ? {
        label: view.label || `MLS# ${String(view.filters['mlsNumber'])}`,
        url: listingUrl(str(view.filters['mlsNumber'])),
        at: view.at,
      }
    : undefined

  const search = latestBy(
    history.filter((h) => h.filters['type'] === 'search'),
    (h) => h.at,
  )
  const lastSearch = search
    ? {
        label: search.label || str(search.filters['location']) || 'Home search',
        url: absoluteUrl(str(search.filters['url'])),
        location: str(search.filters['location']),
        at: search.at,
      }
    : undefined

  const fav = latestBy(input.favorites, (f) => toDate(f['savedAt']))
  const lastFavorite: LeadProfileLink | undefined = fav
    ? {
        label:
          [str(fav['address']) || `MLS# ${String(fav['mlsNumber'])}`, formatPrice(fav['price'])]
            .filter(Boolean)
            .join(', '),
        url: listingUrl(str(fav['mlsNumber'])),
        at: toDate(fav['savedAt']),
      }
    : undefined

  const active = input.savedSearches.filter(
    (s) => (s.deliveryStatus ?? 'active') === 'active',
  )
  const frequencies = [...new Set(active.map((s) => s.alertFrequency || 'daily'))]
  const emailAlerts = input.savedSearches.length
    ? active.length
      ? `On (${frequencies.join(', ')})`
      : 'Off'
    : undefined

  const state = input.state ?? undefined
  const lastActivity = latestBy(
    [
      state?.lastActivityAt
        ? { at: state.lastActivityAt, type: state.lastActivityType || 'Activity' }
        : null,
      lastViewed?.at ? { at: lastViewed.at, type: 'Viewed a home' } : null,
      lastSearch?.at ? { at: lastSearch.at, type: 'Searched homes' } : null,
      lastFavorite?.at ? { at: lastFavorite.at, type: 'Favorited a home' } : null,
    ].filter((x): x is { at: Date; type: string } => x !== null),
    (x) => x.at,
  )

  return {
    email: input.email,
    ...(input.accountCreatedAt ? { accountCreatedAt: input.accountCreatedAt } : {}),
    ...(lastActivity
      ? { lastActivityAt: lastActivity.at, lastActivityType: lastActivity.type }
      : {}),
    ...(lastViewed ? { lastViewed } : {}),
    totalViews: input.totalViews,
    favoritesCount: input.favorites.length,
    ...(lastFavorite ? { lastFavorite } : {}),
    savedSearchCount: input.savedSearches.length,
    savedSearchLinks: input.savedSearches
      .slice(0, SAVED_SEARCH_LINK_LIMIT)
      .map((s) => siteUrl(`/account/saved-searches/${s.id}`)),
    ...(emailAlerts ? { emailAlerts } : {}),
    ...(lastSearch ? { lastSearch } : {}),
    ...(state?.emailLastOpenedAt ? { emailLastOpenedAt: state.emailLastOpenedAt } : {}),
    ...(state?.emailLastClickedAt ? { emailLastClickedAt: state.emailLastClickedAt } : {}),
    ...(state?.lastTourRequest ? { lastTourRequest: state.lastTourRequest } : {}),
  }
}

// ─── FHF source ─────────────────────────────────────────────────────────────

export const fhfLeadProfileSource: LeadProfileSource = {
  name: 'fhf',
  async load(rawEmail: string): Promise<LeadProfile | null> {
    const email = rawEmail.trim().toLowerCase()
    const [user, state, totalViews] = await Promise.all([
      SiteUserModel.findOne({ email })
        .select('favorites searchHistory createdAt')
        .lean(),
      LeadFieldSyncModel.findOne({ email }).lean(),
      LeadViewEventModel.countDocuments({ email }),
    ])
    if (!user && !state) return null

    const savedSearches = user
      ? await SavedSearchModel.find({ userId: user._id })
          .select('deliveryStatus alertFrequency createdAt')
          .sort({ createdAt: -1 })
          .lean()
      : []

    return buildLeadProfile({
      email,
      ...(user?.createdAt ? { accountCreatedAt: user.createdAt } : {}),
      favorites: (user?.favorites || []) as Array<Record<string, unknown>>,
      searchHistory: (user?.searchHistory || []) as Array<Record<string, unknown>>,
      totalViews,
      savedSearches: savedSearches.map((s) => ({
        id: String(s._id),
        deliveryStatus: s.deliveryStatus,
        alertFrequency: s.alertFrequency,
      })),
      state: state
        ? {
            lastActivityAt: state.lastActivityAt,
            lastActivityType: state.lastActivityType,
            emailLastOpenedAt: state.emailLastOpenedAt,
            emailLastClickedAt: state.emailLastClickedAt,
            lastTourRequest: state.lastTourRequest,
          }
        : null,
    })
  },
}
