/**
 * Seller signals from county public records (Repliers PublicRecord add-on),
 * for agents only: owner-occupied vs absentee, years owned, equity, liens,
 * foreclosure. Never shown on the public site.
 */
import { PUBLIC_RECORD_AREAS } from './publicRecordAddress.js'

export const SELLER_SIGNAL_FIELDS = [
  'locationId',
  'name',
  'address.zip',
  'publicRecord.ownerFullName',
  'publicRecord.mailerAddress',
  'publicRecord.mailingCity',
  'publicRecord.mailingState',
  'publicRecord.mailingZip5',
  'publicRecord.ownershipStartDate',
  'publicRecord.purchaseSaleDate',
  'publicRecord.purchasePrice',
  'publicRecord.marketValue',
  'publicRecord.equityCurrEstimatedBal',
  'publicRecord.ltvCurrEstComb',
  'publicRecord.totalOpenLienBalance',
  'publicRecord.lenderName',
  'publicRecord.foreclosureStatus',
].join(',')

type Record_ = Record<string, unknown>

const str = (v: unknown) => (v == null ? '' : String(v).trim())
const num = (v: unknown) => {
  const raw = str(v).replace(/[$,]/g, '')
  if (!raw) return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}
const money = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n)

/** YYYYMMDD or YYYY-MM-DD → Date (UTC), else null. */
function recordDate(v: unknown): Date | null {
  const digits = str(v).replace(/-/g, '')
  if (!/^\d{8}$/.test(digits)) return null
  const d = new Date(Date.UTC(+digits.slice(0, 4), +digits.slice(4, 6) - 1, +digits.slice(6, 8)))
  return Number.isNaN(d.getTime()) ? null : d
}

const streetNumberOf = (line: string) => line.match(/^\s*(\d+)/)?.[1] ?? ''

export type SellerSignals = {
  absentee: boolean | null
  yearsOwned: number | null
  purchasePrice: number | null
  purchaseYear: number | null
  marketValue: number | null
  equity: number | null
  ltv: number | null
  openLiens: number | null
  lender: string
  foreclosure: string
  ownerIsEntity: boolean
  score: number
}

/** Pure: read one parcel's public record into signals and a 0-10 score. */
export function sellerSignals(
  site: { name?: unknown; zip?: unknown },
  pr: Record_ | null | undefined,
  now = new Date()
): SellerSignals {
  const r = pr ?? {}
  const siteLine = str(site.name)
  const mailLine = str(r.mailerAddress)
  const mailZip = str(r.mailingZip5)
  const absentee =
    mailLine && siteLine
      ? streetNumberOf(mailLine) !== streetNumberOf(siteLine) ||
        (!!mailZip && !!str(site.zip) && mailZip !== str(site.zip))
      : null
  const owned = recordDate(r.ownershipStartDate) ?? recordDate(r.purchaseSaleDate)
  const yearsOwned = owned
    ? Math.floor((now.getTime() - owned.getTime()) / (365.25 * 24 * 3600 * 1000))
    : null
  const bought = recordDate(r.purchaseSaleDate)
  const ltv = num(r.ltvCurrEstComb)
  const purchasePrice = num(r.purchasePrice)
  const foreclosure = str(r.foreclosureStatus)
  const ownerIsEntity = /\b(TRUST|ESTATE|LLC|INC|CORP|LP|LTD)\b/i.test(str(r.ownerFullName))

  let score = 0
  if (absentee) score += 2
  if (yearsOwned != null && yearsOwned >= 20) score += 3
  else if (yearsOwned != null && yearsOwned >= 10) score += 2
  if (ltv != null && ltv <= 50) score += 2
  if (foreclosure) score += 2
  if (ownerIsEntity) score += 1

  return {
    absentee,
    yearsOwned,
    purchasePrice: purchasePrice && purchasePrice > 0 ? purchasePrice : null,
    purchaseYear: bought ? bought.getUTCFullYear() : null,
    marketValue: num(r.marketValue),
    equity: num(r.equityCurrEstimatedBal),
    ltv,
    openLiens: num(r.totalOpenLienBalance),
    lender: str(r.lenderName),
    foreclosure,
    ownerIsEntity,
    score: Math.min(score, 10),
  }
}

/** Plain-text CRM note body. */
export function sellerSignalsNote(s: SellerSignals, address: string): string {
  const lines = [`Property: ${address}`]
  if (s.absentee != null) {
    lines.push(s.absentee ? 'Absentee owner (tax bill mailed elsewhere)' : 'Owner-occupied')
  }
  if (s.yearsOwned != null) lines.push(`Owned about ${s.yearsOwned} years`)
  if (s.purchasePrice && s.purchaseYear) {
    lines.push(`Bought for ${money(s.purchasePrice)} in ${s.purchaseYear}`)
  }
  if (s.marketValue) lines.push(`County market value: ${money(s.marketValue)}`)
  if (s.equity != null) lines.push(`Est. equity: ${money(s.equity)}`)
  if (s.ltv != null) lines.push(`Est. loan-to-value: ${Math.round(s.ltv)}%`)
  if (s.openLiens) lines.push(`Open liens: ${money(s.openLiens)}`)
  if (s.lender) lines.push(`Lender: ${s.lender}`)
  if (s.foreclosure) lines.push(`Foreclosure status: ${s.foreclosure}`)
  if (s.ownerIsEntity) lines.push('Owned by a trust, estate or company')
  lines.push(`Seller score: ${s.score}/10`, 'Source: county public records via Repliers (estimates).')
  return lines.join('\n')
}

/**
 * Post-estimate-form hook: find the lead's parcel and add a seller-signals
 * note in SureSend. Fire-and-forget; no match means no note.
 */
export async function addSellerSignalsNote(lead: {
  email?: string
  propertyAddress?: string
  customFields?: Record<string, string | number | boolean>
}): Promise<void> {
  const email = str(lead.email)
  const cf = lead.customFields || {}
  const streetNumber = str(cf.street_number)
  const streetName = str(cf.street_name)
  const zip = str(cf.zip)
  if (!email || !streetNumber || !streetName) return

  // Loaded here so the pure helpers above import without app config.
  const { repliersService } = await import('./instances.js')
  const { trackLeadActivitySafe } = await import('./leadActivity.js')

  // The street line of the address the visitor picked keeps NW/SE and units.
  const line = str(lead.propertyAddress).split(',')[0]?.trim() ?? ''
  const search = streetNumberOf(line) === streetNumber ? line : `${streetNumber} ${streetName}`
  const found = await repliersService.listings.locationsAutocomplete({
    search: search.slice(0, 100),
    source: ['PublicRecord'],
    type: ['property'],
    area: PUBLIC_RECORD_AREAS,
    resultsPerPage: 5,
    fields: 'locationId,name,address.zip',
  })
  const rows = (found?.locations ?? []) as Record_[]
  const hit = rows.find((row) => {
    const name = str(row.name)
    const rowZip = str((row.address as Record_ | undefined)?.zip)
    return streetNumberOf(name) === streetNumber && (!zip || rowZip === zip)
  })
  if (!hit?.locationId) return

  const detail = await repliersService.listings.searchLocations({
    locationId: [str(hit.locationId)],
    source: ['PublicRecord'],
    type: ['property'],
    fields: SELLER_SIGNAL_FIELDS,
  })
  const loc = (detail?.locations?.[0] ?? null) as Record_ | null
  if (!loc?.publicRecord) return

  const signals = sellerSignals(
    { name: loc.name, zip: (loc.address as Record_ | undefined)?.zip },
    loc.publicRecord as Record_
  )
  const address = str(lead.propertyAddress) || str(loc.name)
  await trackLeadActivitySafe({
    email,
    ruusterEvent: 'seller_signals',
    note: {
      subject: `Seller signals (public record) — score ${signals.score}/10`,
      body: sellerSignalsNote(signals, address),
    },
    metadata: { sellerScore: signals.score },
  })
}
