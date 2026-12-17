/**
 * Seasonal rentals (Andy, 2026-12-17): a lease counts as seasonal when any of
 * the MLS "Rental Information {Month}" fields is set to Seasonal, or the
 * public remarks say "seasonal" (catches listings filed without the months).
 *
 * The month fields exist on Beaches MLS (board 175) only; Miami MLS (177)
 * listings match through the remarks. Dec 17 2026, active leases: January
 * Seasonal 1,606, December 1,451, remarks "seasonal" 2,054 (175: 1,336,
 * 177: 718).
 *
 * `seasonal=true` becomes a Repliers POST body `queries` union, one branch per
 * month, one remarks branch and one Miami furnished short-lease branch,
 * multiplied with any branches already there.
 */

export const SEASONAL_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const

export const seasonalMonthField = (month: (typeof SEASONAL_MONTHS)[number]) =>
  `raw.CustomProperty_CustomFields_RentalInformation${month}`

export const SEASONAL_BRANCHES: ReadonlyArray<Record<string, unknown>> = [
  ...SEASONAL_MONTHS.map((month) => ({ [seasonalMonthField(month)]: 'Seasonal' })),
  { search: 'seasonal', searchFields: 'details.description' },
  // Miami MLS has no month fields: furnished with a lease under a year
  // (Dec 17 2026: 1,109 furnished LessThan1Year, only 253 say "seasonal").
  { 'raw.Furnished': 'Furnished', 'raw.LeaseTerm': ['LessThan1Year', 'MonthToMonth'] },
]

const isOn = (value: unknown) => value === true || value === 'true'

/** Rewrites `seasonal` into lease + query branches, in place. */
export function applySeasonalFilter(params: Record<string, any>): void {
  if (!('seasonal' in params)) return
  const on = isOn(params['seasonal'])
  delete params['seasonal']
  if (!on) return

  params['type'] = 'lease'
  const body = (params['body'] ?? {}) as { queries?: Array<Record<string, unknown>> }
  const existing = body.queries?.length ? body.queries : [{}]
  // A query can hold one search/searchFields pair: where the caller's branch
  // already searches the remarks, the "seasonal" remarks branch would replace
  // their keywords, so that branch is left out there.
  const queries = existing.flatMap((query) =>
    SEASONAL_BRANCHES.filter((branch) => !('search' in branch && 'search' in query)).map((branch) => ({
      ...query,
      ...branch,
    })),
  )
  params['body'] = { ...body, queries }
}
