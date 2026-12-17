/**
 * "Just sold" blog posts for the team's own closings.
 *
 * Weekly (and from Admin), finds homes our agents listed that closed in the
 * last 12 months (MLS agent ids on TeamMember.repliersAgentIds, boards 175 +
 * 177), and writes one blog post per sale that has none yet. Each post
 * compares the sale with the neighborhood (3+ other sales) or the city (10+)
 * and lists nearby sales; a sale with too few area sales is skipped. Text
 * lives in justSoldPostText.ts.
 *
 * Posts are saved as drafts for review in Admin > Blog, unless
 * JUST_SOLD_AUTO_PUBLISH=1. The slug comes from the address, so a sale is
 * never written twice and an edited or deleted-then-unwanted post is not
 * rewritten while its slug exists.
 */
import { tenant as backendTenant } from '../config/tenant.config.js'
import { BlogModel } from '../models/Blog.js'
import { NeighborhoodPageModel } from '../models/NeighborhoodPage.js'
import { TeamMemberModel } from '../models/TeamMember.js'
import { RplLastStatus, RplStatus } from '../types/repliers.js'
import { slugify } from '../config/activeMarkets.js'
import { logger, repliersListings } from './instances.js'
import { closingDate, isHomeSale } from './soldAlertPicks.js'
import {
  buildJustSoldPost,
  justSoldSlug,
  median,
  pickArea,
  type AreaStats,
  type JustSoldSale,
  type NearbySale,
} from './justSoldPostText.js'

const BOARD_IDS: number[] = (process.env['APP_DEFAULTS_BOARDIDS'] ?? '175,177').split(',').map(Number).filter(Boolean)
const YEAR_MS = 365 * 86_400_000
/** New posts per run, newest closings first, so a first run doesn't dump a year at once. */
const MAX_POSTS_PER_RUN = 15
const FIELDS =
  'mlsNumber,type,class,listPrice,originalPrice,soldPrice,soldDate,timestamps,daysOnMarket,simpleDaysOnMarket,address,details,images,agents'

type Raw = Record<string, unknown>

const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : undefined
}

function streetOf(raw: Raw): string {
  const a = (raw['address'] || {}) as Raw
  const parts = [a['streetNumber'], a['streetDirectionPrefix'] || a['streetDirection'], a['streetName'], a['streetSuffix']]
    .filter(Boolean)
    .map(String)
  if (a['unitNumber']) parts.push(`#${a['unitNumber']}`)
  return parts.join(' ')
}

function toSale(raw: Raw): JustSoldSale | null {
  const a = (raw['address'] || {}) as Raw
  const d = (raw['details'] || {}) as Raw
  const soldPrice = num(raw['soldPrice'])
  const closedAt = closingDate(raw)
  const street = streetOf(raw)
  const city = String(a['city'] || '')
  if (!soldPrice || !closedAt || !street || !city || !isHomeSale(raw)) return null
  const images = raw['images'] as unknown
  const first = Array.isArray(images) && typeof images[0] === 'string' ? (images[0] as string) : undefined
  const dom = raw['simpleDaysOnMarket'] ?? raw['daysOnMarket']
  return {
    mlsNumber: String(raw['mlsNumber']),
    street,
    city,
    zip: a['zip'] ? String(a['zip']).slice(0, 5) : undefined,
    neighborhood: a['neighborhood'] ? String(a['neighborhood']) : undefined,
    soldPrice,
    listPrice: num(raw['listPrice']),
    originalPrice: num(raw['originalPrice']),
    closedAt,
    daysOnMarket: typeof dom === 'number' || typeof dom === 'string' ? Number(dom) || 0 : undefined,
    beds: num(d['numBedrooms']),
    baths: num(d['numBathrooms']),
    sqft: num(d['sqft']),
    yearBuilt: num(d['yearBuilt']),
    homeType: d['style'] ? String(d['style']) : undefined,
    photoUrl: first ? (first.startsWith('http') ? first : `https://cdn.repliers.io/${first}?class=large`) : undefined,
  }
}

async function soldSearch(params: Record<string, unknown>): Promise<Raw[]> {
  const resp = (await repliersListings.search({
    boardId: BOARD_IDS,
    type: 'sale',
    status: [RplStatus.U],
    lastStatus: [RplLastStatus.Sld],
    sortBy: 'soldDateDesc',
    resultsPerPage: 100,
    fields: FIELDS,
    ...params,
  } as never)) as { listings?: Raw[] }
  return resp.listings || []
}

/** Our agents' closed listings over the last year, one per MLS number, with the listing agent. */
async function teamSales(now: Date) {
  const members = await TeamMemberModel.find(
    { active: true, tenantScope: { $in: ['floridahomefinder', 'both'] }, email: { $nin: [null, ''] }, 'repliersAgentIds.0': { $exists: true } },
    { fullName: 1, slug: 1, email: 1, repliersAgentIds: 1 },
  ).lean()
  const minSoldDate = new Date(now.getTime() - YEAR_MS).toISOString().slice(0, 10)
  const out = new Map<string, { sale: JustSoldSale; raw: Raw; member: (typeof members)[number] }>()
  for (const member of members) {
    for (const agent of (member.repliersAgentIds || []).map(String).filter(Boolean)) {
      const rows = await soldSearch({ agent, minSoldDate })
      for (const raw of rows) {
        // Repliers matches `agent` loosely; keep only listings that carry this id.
        if (!((raw['agents'] as Raw[] | undefined) || []).some((a) => String(a?.['agentId']) === agent)) continue
        const sale = toSale(raw)
        if (sale && !out.has(sale.mlsNumber)) out.set(sale.mlsNumber, { sale, raw, member })
      }
    }
  }
  return [...out.values()].sort((a, b) => b.sale.closedAt.getTime() - a.sale.closedAt.getTime())
}

function areaStats(label: string, scope: AreaStats['scope'], rows: JustSoldSale[]): AreaStats | null {
  const medianPrice = median(rows.map((r) => r.soldPrice))
  if (!medianPrice) return null
  return {
    label,
    scope,
    count: rows.length,
    medianPrice,
    medianPricePerSqft: median(rows.filter((r) => r.sqft).map((r) => r.soldPrice / (r.sqft as number))),
    medianDays: median(rows.map((r) => r.daysOnMarket ?? NaN)),
    medianSaleToList: median(rows.filter((r) => r.listPrice).map((r) => r.soldPrice / (r.listPrice as number))),
  }
}

/** Other sales of the same kind (condo or not) in the neighborhood and the city, last 12 months before the sale. */
async function areaFor(sale: JustSoldSale, raw: Raw) {
  const cls = /condo/i.test(String(raw['class'] || '')) ? 'condo' : 'residential'
  const minSoldDate = new Date(sale.closedAt.getTime() - YEAR_MS).toISOString().slice(0, 10)
  const load = async (where: Record<string, unknown>) => {
    const seen = new Map<string, JustSoldSale>()
    for (const r of await soldSearch({ class: cls, minSoldDate, ...where })) {
      const s = toSale(r)
      if (s && s.mlsNumber !== sale.mlsNumber && s.street !== sale.street && s.closedAt <= sale.closedAt) seen.set(s.mlsNumber, s)
    }
    return [...seen.values()]
  }
  const hood = sale.neighborhood ? await load({ city: [sale.city], neighborhood: [sale.neighborhood] }) : []
  const hoodStats = sale.neighborhood ? areaStats(sale.neighborhood, 'neighborhood', hood) : null
  let area = pickArea(hoodStats, null)
  let nearby: NearbySale[] = hood
  if (!area) {
    const city = await load({ city: [sale.city] })
    const cityStats = areaStats(sale.city, 'city', city)
    area = pickArea(null, cityStats)
    nearby = sale.zip ? city.filter((c) => c.zip === sale.zip) : []
  }
  return { area, nearby: nearby.sort((a, b) => b.closedAt.getTime() - a.closedAt.getTime()) }
}

async function neighborhoodUrl(site: string, sale: JustSoldSale): Promise<string | undefined> {
  if (!sale.neighborhood) return undefined
  const page = await NeighborhoodPageModel.findOne({ cityName: sale.city, mlsNames: sale.neighborhood, status: 'approved' })
    .select('citySlug slug')
    .lean()
  return page ? `${site}/${page.citySlug}/${page.slug}` : undefined
}

export interface JustSoldRun {
  checked: number
  created: Array<{ slug: string; title: string; status: string }>
  skipped: Array<{ mlsNumber: string; street: string; reason: string }>
}

export async function runJustSoldPosts(opts: { dryRun?: boolean; now?: Date } = {}): Promise<JustSoldRun> {
  const now = opts.now ?? new Date()
  const site = backendTenant.brand.siteUrl.replace(/\/$/, '')
  const publish = process.env['JUST_SOLD_AUTO_PUBLISH'] === '1'
  const sales = await teamSales(now)
  const run: JustSoldRun = { checked: sales.length, created: [], skipped: [] }

  const slugs = sales.map((s) => justSoldSlug(s.sale))
  const existing = new Set((await BlogModel.find({ slug: { $in: slugs } }, { slug: 1 }).lean()).map((b) => b.slug))

  for (const { sale, raw, member } of sales) {
    if (run.created.length >= MAX_POSTS_PER_RUN) break
    const slug = justSoldSlug(sale)
    if (existing.has(slug)) continue
    const { area, nearby } = await areaFor(sale, raw)
    if (!area) {
      run.skipped.push({ mlsNumber: sale.mlsNumber, street: sale.street, reason: 'too few area sales to compare' })
      continue
    }
    const post = buildJustSoldPost(sale, area, nearby, {
      site,
      cityUrl: `${site}/${slugify(sale.city)}`,
      neighborhoodUrl: await neighborhoodUrl(site, sale),
      listingUrl: `${site}/listing/${sale.mlsNumber}`,
      agentName: member.fullName,
      agentUrl: member.slug ? `${site}/team/${member.slug}` : undefined,
    })
    const status = publish ? 'published' : 'draft'
    if (!opts.dryRun) {
      await BlogModel.create({
        slug: post.slug,
        title: post.title,
        description: post.description,
        content: post.content,
        featuredImageUrl: sale.photoUrl,
        authorEmail: member.email as string,
        authorName: member.fullName,
        status,
        tags: ['Just Sold', sale.city, ...(sale.neighborhood ? [sale.neighborhood] : [])],
        categories: ['Just Sold'],
        metaTitle: post.metaTitle,
        metaDescription: post.metaDescription,
        metaKeywords: post.keywords,
        publishedAt: publish ? now : undefined,
      })
    }
    run.created.push({ slug: post.slug, title: post.title, status })
  }
  logger.info({ data: { checked: run.checked, created: run.created.length, skipped: run.skipped.length, dryRun: !!opts.dryRun } }, '[just-sold-posts] run')
  return run
}
