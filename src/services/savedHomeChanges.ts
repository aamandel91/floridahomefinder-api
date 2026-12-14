/**
 * Pure rules for saved-home alerts (see savedHomeAlerts.ts): what counts as a
 * change since the buyer's baseline, and how it reads in the email.
 */
const CONTRACT = new Set(['Pending', 'Active Under Contract'])
const FOR_SALE = new Set(['Active', 'Coming Soon'])

export type SavedHomeChange =
  | { kind: 'price_drop'; from: number; to: number }
  | { kind: 'under_contract' }
  | { kind: 'sold'; soldPrice?: number }
  | { kind: 'back_on_market'; price?: number }

export type SavedHome = {
  mlsNumber: string
  address?: string
  price?: number
  savedAt?: string
  alertPrice?: number
  alertStatus?: string
}

export type CurrentListing = {
  mlsNumber: string
  listPrice?: number
  soldPrice?: number
  standardStatus?: string
  addressLine: string
  cityLine: string
  imageUrl?: string
}

/** What changed since the buyer's baseline, or null. Pure; exported for tests. */
export function detectChange(saved: SavedHome, now: CurrentListing): SavedHomeChange | null {
  const status = now.standardStatus
  if (!status) return null
  const was = saved.alertStatus ?? 'Active'
  const basePrice = saved.alertPrice ?? saved.price
  if (status === 'Closed' && was !== 'Closed') return { kind: 'sold', soldPrice: now.soldPrice }
  if (CONTRACT.has(status) && !CONTRACT.has(was) && was !== 'Closed') return { kind: 'under_contract' }
  if (FOR_SALE.has(status) && CONTRACT.has(was)) return { kind: 'back_on_market', price: now.listPrice }
  if (
    FOR_SALE.has(status) &&
    typeof basePrice === 'number' &&
    typeof now.listPrice === 'number' &&
    now.listPrice < basePrice
  ) {
    return { kind: 'price_drop', from: basePrice, to: now.listPrice }
  }
  return null
}

function money(n?: number): string {
  if (typeof n !== 'number' || n <= 0) return ''
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n)
}

/** One line per change, e.g. "Price dropped $25,000 to $875,000". Exported for tests. */
export function describeChange(c: SavedHomeChange): string {
  switch (c.kind) {
    case 'price_drop':
      return `Price dropped ${money(c.from - c.to)} to ${money(c.to)}`
    case 'under_contract':
      return 'Went under contract'
    case 'sold':
      return c.soldPrice ? `Sold for ${money(c.soldPrice)}` : 'Sold'
    case 'back_on_market':
      return c.price ? `Back on the market at ${money(c.price)}` : 'Back on the market'
  }
}

export function savedHomesSubject(items: { change: SavedHomeChange; home: CurrentListing }[]): string {
  if (items.length > 1) return `${items.length} of your saved homes changed`
  const { change, home } = items[0]!
  const where = home.addressLine
  switch (change.kind) {
    case 'price_drop':
      return `Price drop: ${where} is now ${money(change.to)}`
    case 'under_contract':
      return `${where} went under contract`
    case 'sold':
      return `${where} sold`
    case 'back_on_market':
      return `${where} is back on the market`
  }
}

