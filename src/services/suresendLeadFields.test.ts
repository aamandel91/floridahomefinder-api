import assert from 'node:assert/strict'

import { buildLeadProfile } from './leadProfile.js'
import {
  FHF_LEAD_FIELDS,
  activityTypeForEvent,
  formatFieldValue,
  profileFieldValues,
  toCustomFieldKeys,
} from './suresendLeadFields.js'

const t = (iso: string) => new Date(iso)

// ─── Profile from FHF data ──────────────────────────────────────────────────

const profile = buildLeadProfile({
  email: 'lead@example.com',
  accountCreatedAt: t('2026-11-01T15:00:00Z'),
  favorites: [
    { mlsNumber: 'A1', address: '1 Old St', price: 300000, savedAt: '2026-12-01T12:00:00Z' },
    { mlsNumber: 'B2', address: '2 New St', price: 525000, savedAt: '2026-12-05T12:00:00Z' },
  ],
  searchHistory: [
    { filters: { type: 'property_view', mlsNumber: 'C3' }, label: '3 View Ave, Boca Raton', timestamp: '2026-12-10T12:00:00Z' },
    { filters: { type: 'property_view', mlsNumber: 'D4' }, label: '4 Older Ave', timestamp: '2026-12-02T12:00:00Z' },
    { filters: { type: 'search', url: '/search?city=Boca+Raton', location: 'Boca Raton' }, label: 'Boca Raton, 3+ beds', timestamp: '2026-12-09T12:00:00Z' },
  ],
  totalViews: 17,
  savedSearches: [
    { id: 's1', deliveryStatus: 'active', alertFrequency: 'daily' },
    { id: 's2', deliveryStatus: 'paused', alertFrequency: 'weekly' },
  ],
  state: {
    lastActivityAt: t('2026-12-11T12:00:00Z'),
    lastActivityType: 'Clicked an email',
    emailLastClickedAt: t('2026-12-11T12:00:00Z'),
    lastTourRequest: { label: '9 Tour Ln', at: t('2026-12-08T12:00:00Z') },
  },
})

assert.equal(profile.lastViewed?.label, '3 View Ave, Boca Raton')
assert.match(profile.lastViewed?.url ?? '', /\/listing\/C3$/)
assert.equal(profile.totalViews, 17)
assert.equal(profile.favoritesCount, 2)
assert.equal(profile.lastFavorite?.label, '2 New St, $525,000')
assert.match(profile.lastFavorite?.url ?? '', /\/listing\/B2$/)
assert.equal(profile.lastSearch?.label, 'Boca Raton, 3+ beds')
assert.equal(profile.lastSearch?.location, 'Boca Raton')
assert.match(profile.lastSearch?.url ?? '', /^https?:\/\/.+\/search\?city=Boca\+Raton$/)
assert.equal(profile.savedSearchCount, 2)
assert.equal(profile.savedSearchLinks.length, 2)
assert.match(profile.savedSearchLinks[0] ?? '', /\/account\/saved-searches\/s1$/)
assert.equal(profile.emailAlerts, 'On (daily)')
// State is newer than any view/search/favorite → wins.
assert.equal(profile.lastActivityType, 'Clicked an email')
assert.equal(profile.lastTourRequest?.label, '9 Tour Ln')

// Older leads with no state fall back to their latest recorded action.
const fallback = buildLeadProfile({
  email: 'old@example.com',
  favorites: [],
  searchHistory: [
    { filters: { type: 'property_view', mlsNumber: 'C3' }, label: 'x', timestamp: '2026-12-10T12:00:00Z' },
  ],
  totalViews: 1,
  savedSearches: [{ id: 's9', deliveryStatus: 'paused' }],
})
assert.equal(fallback.lastActivityType, 'Viewed a home')
assert.equal(fallback.emailAlerts, 'Off')
assert.equal(fallback.lastFavorite, undefined)

const empty = buildLeadProfile({ email: 'e@example.com', favorites: [], searchHistory: [], totalViews: 0, savedSearches: [] })
assert.equal(empty.emailAlerts, undefined)
assert.equal(empty.lastActivityAt, undefined)

// ─── Field values ───────────────────────────────────────────────────────────

const d = t('2026-12-12T17:41:00Z')
assert.equal(formatFieldValue(d, 'date'), '2026-12-12')
assert.equal(formatFieldValue(t('2026-12-13T02:00:00Z'), 'date'), '2026-12-12') // still the 12th in ET
assert.match(String(formatFieldValue(d, 'text')), /Dec 12, 2026.*12:41.*PM ET/)
assert.equal(formatFieldValue(undefined), undefined)
assert.equal(formatFieldValue(''), undefined)
assert.equal(formatFieldValue(0), 0)

const values = profileFieldValues(profile)
assert.equal(values['FHF | Total Views'], 17)
assert.equal(values['FHF | Favorited Homes'], 2)
assert.equal(values['FHF | Last Activity Type'], 'Clicked an email')
assert.equal(values['FHF | Email Last Opened'], undefined) // no data → field omitted
assert.ok(Object.keys(values).every((k) => FHF_LEAD_FIELDS.some((f) => f.label === k)))

// Labels map to SureSend keys; labels not created in SureSend are dropped.
assert.deepEqual(
  toCustomFieldKeys(
    { 'FHF | Total Views': 17, 'FHF | Last Viewed': '3 View Ave' },
    [{ key: 'fhf_total_views', label: 'FHF | Total Views' }],
  ),
  { fhf_total_views: 17 },
)

// ─── Activity types ─────────────────────────────────────────────────────────

assert.equal(activityTypeForEvent('lead.favorite'), 'Favorited a home')
assert.equal(activityTypeForEvent('lead.email_click'), 'Clicked an email')
assert.equal(activityTypeForEvent('lead.email_open'), null)
assert.equal(activityTypeForEvent('lead.repeat_view'), null)
assert.equal(activityTypeForEvent('lead.tag_applied'), null)

console.log('suresendLeadFields tests passed')
