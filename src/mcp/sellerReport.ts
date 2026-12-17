import config from '../config.js'
import { tenant } from '../config/tenant.config.js'
import { serverSite } from './site.js'
import { RplStandardStatus, RplStatus } from '../types/repliers.js'
import { stylesForPropertyType } from '../services/cma.js'
import { buyersForHome } from '../services/agentTools.js'
import type { McpContext } from './context.js'
import { loadListing, candidateFromListing, listingEngagement, type Listing } from './listingSignals.js'
import {
  toComp,
  rankComps,
  MIN_CORE,
  zipTrendPerMonth,
  priceCutStats,
  pricePosition,
  median,
  monthlyPayment,
  type Comp,
  type RankedComp,
  type Subject,
} from './sellerReportRules.js'

const DAY_MS = 86_400_000
const ZIP_SOLD_PAGES = 3

// Kept under Repliers' 500-character `fields` limit.
const FIELDS =
  'mlsNumber,status,standardStatus,lastStatus,listPrice,originalPrice,soldPrice,soldDate,timestamps.closedDate,' +
  'listDate,updatedOn,daysOnMarket,address,map,details.numBedrooms,details.numBathrooms,details.sqft,' +
  'details.yearBuilt,details.style,details.waterfront,raw.WaterfrontYN,raw.PoolPrivateYN,raw.ConcessionsAmount'

function day(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export type SellerReportInput = {
  mlsNumber: string
  radiusMiles?: number
  soldDays?: number
  maxComps?: number
  includeRates?: boolean
  includeBuyers?: boolean
}

function subjectOf(l: Listing): Subject & { style?: string } {
  const c = toComp(l)
  const d = (l['details'] || {}) as Record<string, unknown>
  return {
    mlsNumber: c.mlsNumber,
    address: c.address,
    city: c.city,
    zip: c.zip,
    subdivision: c.subdivision,
    lat: c.lat,
    long: c.long,
    beds: c.beds,
    baths: c.baths,
    sqft: c.sqft,
    yearBuilt: c.yearBuilt,
    waterfront: c.waterfront,
    pool: c.pool,
    listPrice: c.listPrice,
    originalPrice: c.originalPrice,
    daysOnMarket: c.daysOnMarket,
    style: d['style'] ? String(d['style']) : undefined,
  }
}

function compRow(r: RankedComp) {
  return {
    mlsNumber: r.mlsNumber,
    address: r.address,
    status: r.status,
    listPrice: r.listPrice,
    originalPrice: r.originalPrice,
    soldPrice: r.soldPrice,
    netSoldPrice: r.netSoldPrice !== r.soldPrice ? r.netSoldPrice : undefined,
    adjustedSoldPrice: r.adjustedSoldPrice !== r.netSoldPrice ? r.adjustedSoldPrice : undefined,
    closedDate: r.closedDate,
    saleToListPct: r.saleToList,
    daysOnMarket: r.daysOnMarket,
    beds: r.beds,
    baths: r.baths,
    sqft: r.sqft,
    pricePerSqft: r.pricePerSqft,
    yearBuilt: r.yearBuilt,
    waterfront: r.waterfront,
    pool: r.pool,
    subdivision: r.subdivision,
    distanceMi: r.distanceMi,
    tier: r.tier,
    similarity: r.score,
    flags: r.flags.length ? r.flags : undefined,
    url: `${tenant.brand.siteUrl}/listing/${r.mlsNumber}`,
  }
}

/** Freddie Mac 30-year rate (FRED MORTGAGE30US). null when unreachable. */
export async function latestMortgageRate(): Promise<{ ratePct: number; weekOf: string } | null> {
  try {
    const res = await fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=MORTGAGE30US', {
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) return null
    const lines = (await res.text()).trim().split('\n').slice(1)
    for (let i = lines.length - 1; i >= 0; i--) {
      const [date, value] = lines[i]!.split(',')
      const rate = Number(value)
      if (date && Number.isFinite(rate) && rate > 0) return { ratePct: rate, weekOf: date }
    }
    return null
  } catch {
    return null
  }
}

export async function buildSellerReport(ctx: McpContext, input: SellerReportInput, now = new Date()) {
  const radius = input.radiusMiles ?? 1
  const soldDays = input.soldDays ?? 180
  const max = input.maxComps ?? 8
  const listing = await loadListing(ctx, input.mlsNumber.trim())
  const s = subjectOf(listing)
  const styles = stylesForPropertyType(s.style) ?? (s.style ? [s.style] : undefined)
  const warnings: string[] = []
  if (!s.lat || !s.long) warnings.push('The listing has no map point: comps are matched by subdivision and city only.')
  if (!s.sqft) warnings.push('The listing has no living area: comps are not filtered by size.')

  const base: Record<string, unknown> = {
    boardId: config.settings.defaults.boardId,
    type: 'sale',
    fields: FIELDS,
    resultsPerPage: 100,
    ...(styles?.length ? { style: styles } : {}),
  }
  const similar: Record<string, unknown> = {
    ...(s.beds ? { minBeds: Math.max(0, s.beds - 1), maxBeds: s.beds + 1 } : {}),
    ...(s.sqft ? { minSqft: Math.floor(s.sqft * 0.8), maxSqft: Math.ceil(s.sqft * 1.2) } : {}),
  }
  const near = s.lat && s.long ? { lat: String(s.lat), long: String(s.long), radius, radiusUnit: 'mi' } : null
  const soldWindow = {
    status: [RplStatus.U],
    lastStatus: 'Sld',
    minClosedDate: day(new Date(now.getTime() - soldDays * DAY_MS)),
    maxClosedDate: day(now),
  }
  const buckets = {
    active: { standardStatus: [RplStandardStatus.Active, RplStandardStatus.ComingSoon] },
    underContract: { standardStatus: [RplStandardStatus.ActiveUnderContract, RplStandardStatus.Pending] },
    sold: soldWindow,
    didNotSell: {
      standardStatus: [RplStandardStatus.Expired, RplStandardStatus.Withdrawn, RplStandardStatus.Canceled],
      minUpdatedOn: day(new Date(now.getTime() - soldDays * DAY_MS)),
    },
  }

  // Repliers refuses standardStatus combined with status, and a few rows carry a stale
  // standardStatus (a relisted home still "Canceled"): drop rows whose status disagrees.
  const statusFits = (bucket: string, row: Listing): boolean => {
    const want = bucket === 'active' ? 'A' : bucket === 'did not sell' ? 'U' : undefined
    return !want || row.status === want
  }

  const search = async (params: Record<string, unknown>): Promise<{ rows: Listing[]; count: number }> => {
    const res = (await ctx.listings.search({ ...base, ...params } as never, false)) as { listings?: Listing[]; count?: number }
    return { rows: res.listings ?? [], count: res.count ?? 0 }
  }
  // Nearby first (radius + same subdivision); the same city only for a bucket
  // that has fewer than MIN_CORE comps nearby.
  const nearScopes: Array<Record<string, unknown>> = [
    ...(near ? [near] : []),
    ...(s.subdivision ? [{ neighborhood: [s.subdivision] }] : []),
  ]
  const failures: string[] = []
  const pull = async (name: string, extra: Record<string, unknown>, scopes: Array<Record<string, unknown>>): Promise<Comp[]> => {
    const results = await Promise.all(
      scopes.map((scope) =>
        search({ ...similar, ...extra, ...scope }).catch((err) => {
          failures.push(`${name}: ${err instanceof Error ? err.message.slice(0, 120) : 'failed'}`)
          return { rows: [], count: 0 }
        }),
      ),
    )
    return results.flatMap((r) => r.rows).filter((row) => statusFits(name, row)).map(toComp)
  }
  const pullWithCity = async (name: string, extra: Record<string, unknown>) => {
    let pool = nearScopes.length ? await pull(name, extra, nearScopes) : []
    if (s.city && rankComps(pool, s, { radiusMi: radius, max: 50, now }).length < MIN_CORE) {
      pool = [...pool, ...(await pull(name, extra, [{ city: [s.city] }]))]
    }
    return pool
  }

  // Up to ZIP_SOLD_PAGES pages (100 each) so the trend sees the whole window in most ZIPs.
  const zipSold = s.zip
    ? (async () => {
        const params = { ...soldWindow, zip: [s.zip], sortBy: 'soldDateDesc' }
        const first = await search(params)
        const pages = Math.min(ZIP_SOLD_PAGES, Math.ceil(first.count / 100))
        const more = await Promise.all(
          Array.from({ length: Math.max(0, pages - 1) }, (_, i) => search({ ...params, pageNum: i + 2 }).catch(() => ({ rows: [], count: 0 }))),
        )
        return { rows: [...first.rows, ...more.flatMap((r) => r.rows)], count: first.count }
      })().catch(() => {
        failures.push('ZIP sales could not be read')
        return { rows: [] as Listing[], count: 0 }
      })
    : Promise.resolve({ rows: [] as Listing[], count: 0 })
  const zipActive = s.zip
    ? search({ ...buckets.active, zip: [s.zip] }).catch(() => {
        failures.push('ZIP actives could not be read')
        return { rows: [], count: 0 }
      })
    : Promise.resolve({ rows: [], count: 0 })

  const [activePool, ucPool, soldPool, dnsPool, zipSoldRes, zipActiveRes, engagement, buyers, rate] = await Promise.all([
    pullWithCity('active', buckets.active),
    pullWithCity('under contract', buckets.underContract),
    pullWithCity('sold', buckets.sold),
    pullWithCity('did not sell', buckets.didNotSell),
    zipSold,
    zipActive,
    listingEngagement(s.mlsNumber, now).catch(() => null),
    input.includeBuyers === false
      ? Promise.resolve(null)
      : (async () => {
          const home = candidateFromListing(listing)
          return home ? buyersForHome(home).catch(() => null) : null
        })(),
    input.includeRates === false ? Promise.resolve(null) : latestMortgageRate(),
  ])

  const zipSales = zipSoldRes.rows.map(toComp)
  const trend = zipTrendPerMonth(zipSales, now)
  if (trend === null) warnings.push('Sold prices are not time-adjusted: fewer than 10 ZIP sales or 3 months of sales.')
  const opts = { radiusMi: radius, max, trendPerMonth: trend, now }
  const active = rankComps(activePool, s, opts)
  const underContract = rankComps(ucPool, s, opts)
  const sold = rankComps(soldPool, s, opts)
  const didNotSell = rankComps(dnsPool, s, opts)

  // A home that didn't sell may be back on the market or sold since.
  const laterByAddress = new Map<string, string>()
  for (const c of [...activePool, ...ucPool]) laterByAddress.set(c.address.toLowerCase(), `back on the market (${c.mlsNumber})`)
  for (const c of soldPool) laterByAddress.set(c.address.toLowerCase(), `later sold (${c.mlsNumber})`)

  const subjectPsf = s.listPrice && s.sqft ? Math.round(s.listPrice / s.sqft) : undefined
  const soldPsf = sold.map((c) => c.pricePerSqft!).filter(Boolean)
  const activePsf = active.map((c) => c.pricePerSqft!).filter(Boolean)
  const zipDom = median(zipSales.map((c) => c.daysOnMarket!).filter((n) => n >= 0))
  const zipSaleToList = median(zipSales.filter((c) => c.soldPrice && c.listPrice).map((c) => c.soldPrice! / c.listPrice!))
  const zipActiveCount = zipActiveRes.count
  const zipSold6m = zipSoldRes.count
  const monthsOfSupply = zipSold6m ? Math.round((zipActiveCount / (zipSold6m / (soldDays / 30.4375))) * 10) / 10 : null

  const payment = rate && s.listPrice
    ? {
        freddieMac30YrPct: rate.ratePct,
        weekOf: rate.weekOf,
        assumptions: '20% down, 30-year fixed, principal and interest only',
        atToday: monthlyPayment(s.listPrice * 0.8, rate.ratePct),
        atOnePointLower: monthlyPayment(s.listPrice * 0.8, Math.max(0, rate.ratePct - 1)),
      }
    : null

  return {
    site: serverSite(),
    generatedAt: now.toISOString(),
    subject: {
      ...s,
      pricePerSqft: subjectPsf,
      priceChangePct:
        s.listPrice && s.originalPrice && s.originalPrice !== s.listPrice
          ? Math.round(((s.listPrice - s.originalPrice) / s.originalPrice) * 1000) / 10
          : 0,
      url: `${tenant.brand.siteUrl}/listing/${s.mlsNumber}`,
    },
    atAGlance: {
      activeComps: active.length,
      underContractComps: underContract.length,
      soldComps: sold.length,
      didNotSellComps: didNotSell.length,
      soldMedianAdjustedPrice: median(sold.map((c) => c.adjustedSoldPrice ?? c.netSoldPrice ?? 0).filter(Boolean)),
      soldMedianPricePerSqft: median(soldPsf),
      activeMedianPricePerSqft: median(activePsf),
      positionVsSold: pricePosition(subjectPsf, soldPsf),
      positionVsActive: pricePosition(subjectPsf, activePsf),
    },
    websiteActivity: engagement,
    buyersWhoFit: buyers
      ? {
          count: buyers.length,
          note: 'FloridaHomeFinder buyers whose saved search or browsing fits this home (names via listing_prospects).',
        }
      : null,
    activeComps: active.map(compRow),
    underContractComps: underContract.map(compRow),
    soldComps: sold.map(compRow),
    didNotSell: didNotSell.map((c) => ({ ...compRow(c), since: laterByAddress.get(c.address.toLowerCase()) })),
    zipMarket: s.zip
      ? {
          zip: s.zip,
          soldLastDays: soldDays,
          sold: zipSold6m,
          activeNow: zipActiveCount,
          monthsOfSupply,
          medianDaysOnMarket: zipDom != null ? Math.round(zipDom) : null,
          medianSaleToListPct: zipSaleToList != null ? Math.round(zipSaleToList * 1000) / 10 : null,
          pricePerSqftTrendPerMonthPct: trend != null ? Math.round(trend * 1000) / 10 : null,
          priceCuts: priceCutStats(zipActiveRes.rows.filter((row) => statusFits('active', row)).map(toComp)),
          sampled: zipSold6m > zipSoldRes.rows.length ? `newest ${zipSoldRes.rows.length} of ${zipSold6m} sales used for medians` : undefined,
        }
      : null,
    mortgage: payment,
    rules: {
      radiusMiles: radius,
      soldDays,
      order: 'same subdivision, then within the radius, then same city only when fewer than 3 nearby',
      size: 'same beds and living area within 15%; 20% or one more bedroom only when fewer than 3, flagged',
      water: 'waterfront matches first',
      soldPrices: 'net of seller concessions when the MLS has them, moved to today by the ZIP $/sq ft trend (max 1%/month, skipped under 10 sales)',
      excluded: 'commercial listings; rentals',
    },
    warnings: [...warnings, ...failures],
    notInThisReport: 'ShowingTime showings/feedback, ListTrac views on other sites and Meta ads are outside this server.',
  }
}
