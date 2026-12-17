/**
 * Pure text for "Just sold" blog posts (see justSoldPosts.ts). No config
 * imports, so tests can load it without env.
 *
 * Each post is built to rank for the address and the neighborhood: the
 * address is in the title, URL, H1 (page title) and H2s, and the body holds
 * numbers only this sale has (price, list-to-sale, days on market) next to
 * the area's last 12 months, a table of nearby sales and links to the area
 * pages. Posts without enough area sales to compare are never written.
 */

export interface JustSoldSale {
  mlsNumber: string
  street: string
  city: string
  zip?: string
  neighborhood?: string
  soldPrice: number
  listPrice?: number
  originalPrice?: number
  closedAt: Date
  daysOnMarket?: number
  beds?: number
  baths?: number
  sqft?: number
  yearBuilt?: number
  /** "Condo" or "Single family" etc., for copy only. */
  homeType?: string
  photoUrl?: string
}

export interface AreaStats {
  /** "Boca Pointe" or "Boca Raton": the area the numbers cover. */
  label: string
  scope: 'neighborhood' | 'city'
  /** Other closed sales in the area, last 12 months (this sale excluded). */
  count: number
  medianPrice: number
  medianPricePerSqft?: number
  medianDays?: number
  /** Median sold / last list price, e.g. 0.97. */
  medianSaleToList?: number
}

export interface NearbySale {
  street: string
  beds?: number
  baths?: number
  sqft?: number
  soldPrice: number
  closedAt: Date
}

export interface PostLinks {
  site: string
  cityUrl: string
  neighborhoodUrl?: string
  listingUrl: string
  agentName?: string
  agentUrl?: string
}

/** Floors: fewer area sales than this and no post is written. */
export const POST_RULES = {
  minNeighborhoodSales: 3,
  minCitySales: 10,
  maxNearbyRows: 5,
} as const

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`
const pct = (n: number) => `${Math.round(n * 1000) / 10}%`
const monthYear = (d: Date) => d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'America/New_York' })
const shortDate = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' })

/** Median of the finite, non-negative values (0 counts: a 0-day sale is real). */
export function median(values: number[]): number | undefined {
  const v = values.filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b)
  if (!v.length) return undefined
  const mid = Math.floor(v.length / 2)
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2
}

export function slugPart(value: string): string {
  return value
    .toLowerCase()
    .replace(/#/g, ' unit ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function justSoldSlug(sale: Pick<JustSoldSale, 'street' | 'city' | 'zip'>): string {
  return ['just-sold', slugPart(sale.street), slugPart(sale.city), 'fl', sale.zip ? slugPart(sale.zip) : '']
    .filter(Boolean)
    .join('-')
}

/** Picks the area the post compares against, or null when neither area has enough sales. */
export function pickArea(neighborhood: AreaStats | null, city: AreaStats | null): AreaStats | null {
  if (neighborhood && neighborhood.count >= POST_RULES.minNeighborhoodSales) return neighborhood
  if (city && city.count >= POST_RULES.minCitySales) return city
  return null
}

function factsLine(s: JustSoldSale): string {
  return [
    s.beds ? `${s.beds} bed` : '',
    s.baths ? `${s.baths} bath` : '',
    s.sqft ? `${s.sqft.toLocaleString('en-US')} sq ft` : '',
    s.yearBuilt ? `built ${s.yearBuilt}` : '',
  ]
    .filter(Boolean)
    .join(', ')
}

function priceVsArea(s: JustSoldSale, a: AreaStats): string {
  const diff = s.soldPrice / a.medianPrice - 1
  if (Math.abs(diff) < 0.03) return `right at the ${a.label} median of ${money(a.medianPrice)}`
  return `${pct(Math.abs(diff))} ${diff > 0 ? 'above' : 'below'} the ${a.label} median of ${money(a.medianPrice)}`
}

function saleToList(s: JustSoldSale): number | undefined {
  return s.listPrice ? s.soldPrice / s.listPrice : undefined
}

/** One post: title, meta and markdown body. */
export function buildJustSoldPost(sale: JustSoldSale, area: AreaStats, nearby: NearbySale[], links: PostLinks) {
  const where = sale.neighborhood ? `${sale.neighborhood}, ${sale.city}` : sale.city
  const address = `${sale.street}, ${sale.city}, FL${sale.zip ? ` ${sale.zip}` : ''}`
  const title = `Just Sold: ${sale.street}, ${sale.city} for ${money(sale.soldPrice)}`
  const facts = factsLine(sale)
  const ratio = saleToList(sale)
  const pricePerSqft = sale.sqft ? sale.soldPrice / sale.sqft : undefined
  const areaLink = area.scope === 'neighborhood' && links.neighborhoodUrl ? links.neighborhoodUrl : links.cityUrl

  const intro =
    `${sale.street} in ${where} closed on ${shortDate(sale.closedAt)} for ${money(sale.soldPrice)}` +
    (facts ? `. The ${sale.homeType ? sale.homeType.toLowerCase() : 'home'} has ${facts}.` : '.')

  const priceLines: string[] = []
  if (sale.listPrice && ratio) {
    priceLines.push(
      `- **Last list price:** ${money(sale.listPrice)}. It sold for ${pct(ratio)} of that` +
        (ratio >= 1 ? ', at or above asking.' : '.'),
    )
  }
  if (sale.originalPrice && sale.listPrice && sale.originalPrice > sale.listPrice) {
    priceLines.push(`- **First list price:** ${money(sale.originalPrice)}, reduced before it sold.`)
  }
  if (sale.daysOnMarket !== undefined) priceLines.push(`- **Days on market:** ${sale.daysOnMarket}`)
  if (pricePerSqft) priceLines.push(`- **Price per square foot:** ${money(pricePerSqft)}`)

  const areaLines: string[] = [
    `- **Homes sold in the last 12 months:** ${area.count}`,
    `- **Median sold price:** ${money(area.medianPrice)}`,
  ]
  if (area.medianPricePerSqft) areaLines.push(`- **Median price per square foot:** ${money(area.medianPricePerSqft)}`)
  if (area.medianDays !== undefined) areaLines.push(`- **Median days on market:** ${Math.round(area.medianDays)}`)
  if (area.medianSaleToList) areaLines.push(`- **Median sold-to-list price:** ${pct(area.medianSaleToList)}`)

  const compare: string[] = [`At ${money(sale.soldPrice)}, this sale came in ${priceVsArea(sale, area)}.`]
  if (pricePerSqft && area.medianPricePerSqft) {
    const d = pricePerSqft / area.medianPricePerSqft - 1
    compare.push(
      Math.abs(d) < 0.03
        ? `Its price per square foot matched the area.`
        : `Its price per square foot was ${pct(Math.abs(d))} ${d > 0 ? 'higher' : 'lower'} than the area's.`,
    )
  }
  if (sale.daysOnMarket !== undefined && area.medianDays !== undefined) {
    compare.push(
      sale.daysOnMarket < area.medianDays
        ? `It sold faster than the typical ${Math.round(area.medianDays)} days.`
        : sale.daysOnMarket > area.medianDays
          ? `It took longer than the typical ${Math.round(area.medianDays)} days.`
          : `It sold in the typical ${Math.round(area.medianDays)} days.`,
    )
  }

  const rows = nearby.slice(0, POST_RULES.maxNearbyRows)
  const table = rows.length
    ? [
        `## Other recent sales near ${sale.street}`,
        '',
        '| Address | Beds | Baths | Sq ft | Sold price | Closed |',
        '| --- | --- | --- | --- | --- | --- |',
        ...rows.map(
          (r) =>
            `| ${r.street.replace(/\|/g, '')} | ${r.beds ?? '–'} | ${r.baths ?? '–'} | ${r.sqft ? r.sqft.toLocaleString('en-US') : '–'} | ${money(r.soldPrice)} | ${monthYear(r.closedAt)} |`,
        ),
        '',
      ]
    : []

  const content = [
    intro,
    '',
    `## ${sale.street} sale details`,
    '',
    ...priceLines,
    '',
    `## How ${sale.street} compares to ${area.label}`,
    '',
    compare.join(' '),
    '',
    `### ${area.label} home sales, last 12 months`,
    '',
    ...areaLines,
    '',
    ...table,
    `## Buying or selling near ${address}?`,
    '',
    `See [homes for sale in ${area.label}](${areaLink})` +
      (area.scope === 'neighborhood' ? ` and across [${sale.city}](${links.cityUrl})` : '') +
      `, look at [the listing for ${sale.street}](${links.listingUrl}), or [get a home value estimate](${links.site}/home-value) for your own home.` +
      (links.agentName && links.agentUrl ? ` This home was listed by [${links.agentName}](${links.agentUrl}).` : ''),
    '',
    `*Sale data from the MLS. Area figures cover other closed sales in ${area.label} over the 12 months before this post.*`,
  ].join('\n')

  const description = `${sale.street} in ${where} sold for ${money(sale.soldPrice)}${ratio ? ` (${pct(ratio)} of list)` : ''}. See how it compares to ${area.count} other ${area.label} sales.`
  return {
    slug: justSoldSlug(sale),
    title,
    description: description.slice(0, 300),
    content,
    metaTitle: `${sale.street}, ${sale.city} FL Sold for ${money(sale.soldPrice)}`.slice(0, 70),
    metaDescription: description.slice(0, 160),
    keywords: [address, `${where} homes sold`, `${sale.city} real estate`].map((k) => k.toLowerCase()),
  }
}
