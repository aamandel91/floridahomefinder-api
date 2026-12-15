import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc.js'
import _ from 'lodash'
import _debug from 'debug'
import type {
  StatsCommunitiesDto,
  StatsNeighborhoodsrankingDto,
  StatsWidgetsDto
} from '../validate/stats.js'
import RepliersListings, {
  RplListingsSearchResponse,
  RplRollingPeriodName,
  StatsMoment
} from './repliers/listings.js'
import {
  RplDateFormat,
  RplDateFormatter,
  RplMonthFormat,
  RplStandardStatus,
  RplStatus,
  RplType
} from '../types/repliers.js'
import { AppConfig } from '../config.js'
import { createHash } from 'node:crypto'
import { CACHE_IO_TIMEOUT_MS, withTimeout } from '../lib/withTimeout.js'
import Keyv from 'keyv'
import KeyvMongo from '@keyv/mongo'
import cached, { Cached } from '../lib/decorators/cached.js'
import type { DataCommunities } from './stats/communities.js'
const debug = _debug('repliers:services:stats')
dayjs.extend(utc)
import config from '../config.js'
import { readMedPriceSqft, readMonthlyMedPriceSqft } from './statsPriceSqft.js'
import { ApiError } from '../lib/errors.js'
import { mlsPlaceName } from '../config/activeMarkets.js'
import {
  summarizeNegotiation,
  type BuyerNegotiationStats,
} from './buyerNegotiation.js'

/** Closing months covered by the buyer negotiation stats. */
const NEGOTIATION_MONTHS = 6
const NEGOTIATION_PAGE_SIZE = 100
/** Busy months (counties) are read up to 300 sales; the rest is skipped and flagged as sampled. */
const NEGOTIATION_MAX_PAGES_PER_MONTH = 3
const NEGOTIATION_FIELDS =
  'mlsNumber,boardId,soldPrice,listPrice,originalPrice,daysOnMarket,raw.OriginalListPrice,raw.CumulativeDaysOnMarket,raw.ClosePrice'

export interface CountyMetric {
  current: number | null
  prior: number | null
  pctChange: number | null
  direction: 'up' | 'down' | 'flat' | null
}

export type MarketCondition =
  | 'strong_seller'
  | 'seller'
  | 'balanced'
  | 'buyer'
  | 'strong_buyer'

export interface MarketTimelineMonth {
  month: string
  newListings: number | null
  soldCount: number | null
  medianSoldPrice: number | null
  /** Median days on market for the closing month (med-daysOnMarket). */
  avgDom: number | null
  soldPriceSqft: number | null
}

export interface CountyStatsResult {
  county: string
  countySlug: string
  scope?: 'county' | 'city' | 'segment' | 'club'
  activeInventory: CountyMetric
  /** Active Under Contract + Pending — homes under contract, not for-sale inventory. */
  underContract: CountyMetric
  /** Median days on market (med-daysOnMarket .med). Response key stays avgDom. */
  avgDom: CountyMetric
  medianSalesPrice: CountyMetric
  newListings: CountyMetric
  closedSales: CountyMetric
  dollarVolume: CountyMetric
  /** Months of supply = Active+Coming Soon ÷ (homes sold/month over previous 3 months) */
  monthsOfInventory: CountyMetric
  /** Average homes sold per month over the previous 3 complete months */
  soldPerMonth: CountyMetric
  /** Monthly absorption % = (soldPerMonth ÷ for-sale inventory) × 100 */
  absorptionRate: CountyMetric
  medianListPrice: CountyMetric
  /** Last 3 months median sold vs 3 months prior */
  priceTrend: CountyMetric
  listPriceSqft: CountyMetric
  soldPriceSqft: CountyMetric
  /**
   * Median sold price ÷ median list price of those same closed sales × 100.
   * Both medians come from the sold query, so each side is the homes that
   * actually closed — not today's active inventory.
   */
  saleToListRatio: CountyMetric
  /** % of closed sales that sold above their own list price (pct-aboveBelowList). */
  aboveAskingPct: number | null
  /** % of closed sales that sold below their own list price (pct-aboveBelowList). */
  belowAskingPct: number | null
  marketCondition: MarketCondition | null
  timeline: MarketTimelineMonth[]
  /** Plain-English 7th-grade reading level summary of the numbers */
  interpretation: string
  updatedAt: string
}

/**
 * MLS property types counted in market dashboards when no style filter is set.
 * Land, Commercial Sale and Business Opportunity are left out: they are not
 * homes and skew inventory, list price and months of supply.
 */
export const MARKET_STATS_PROPERTY_TYPES = ['Residential', 'Residential Income']

export interface MarketStatsScope {
  /** Repliers map parameter: JSON MultiPolygon. When set, named geo filters are ignored. */
  map?: string
  area?: string[]
  city?: string[]
  neighborhood?: string[]
  zip?: string[]
  /**
   * Repliers locationId values (e.g. school district, MLS neighborhood ids).
   * Pass the numeric/string ids returned by the locations/autosuggest API.
   */
  locationId?: string[]
  minPrice?: number
  maxPrice?: number
  propertyClass?: string[]
  style?: string[]
}

const CLUB_STATS_TTL_MS = 15 * 60 * 1000
const CLUB_STATS_STALE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const CITY_COUNTY_STATS_TTL_MS = 24 * 60 * 60 * 1000

function clubStatsCache() {
  const uri = process.env['MONGODB_URI']
  if (uri) {
    // First use is after connectDB repairs SRV DNS. An import-time client
    // connects too early and then never settles.
    const store = new KeyvMongo(uri, {
      collection: 'api_cache',
      serverSelectionTimeoutMS: 8000,
    })
    return new Keyv({ store, namespace: 'clubStats:v1' })
  }
  return new Keyv({ namespace: 'clubStats:v1' })
}

let _clubMarketStatsCache: ReturnType<typeof clubStatsCache> | null = null
/**
 * Cache-key version for a city/county name. Names with a period ("St. Lucie",
 * "Port St. Lucie") were cached with near-empty stats before mlsPlaceName
 * fixed the MLS spelling, and the 24h entry plus its lastGood copy kept
 * serving them. A new key makes those few recompute; others keep their cache.
 */
export function placeKeyVersion(name: string): string {
  return mlsPlaceName(name) !== name ? 'v2:' : ''
}

function clubMarketStatsCache() {
  return (_clubMarketStatsCache ??= clubStatsCache())
}

function makeMetric(current: number | null, prior: number | null): CountyMetric {
  let pctChange: number | null = null
  let direction: CountyMetric['direction'] = null
  if (current !== null && prior !== null && prior !== 0) {
    pctChange = Math.round(((current - prior) / prior) * 100)
    direction = pctChange > 0 ? 'up' : pctChange < 0 ? 'down' : 'flat'
  }
  return { current, prior, pctChange, direction }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

/** Repliers `pct-aboveBelowList` → statistics.aboveBelowList.{above,below} as whole percents. */
export function readAboveBelowList(statistics: unknown): {
  above: number | null
  below: number | null
} {
  const block = (statistics as { aboveBelowList?: { above?: unknown; below?: unknown } } | null)
    ?.aboveBelowList
  const read = (value: unknown): number | null => {
    const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
    if (!Number.isFinite(n)) return null
    return round1(n)
  }
  return { above: read(block?.above), below: read(block?.below) }
}

function avg(nums: number[]): number | null {
  if (!nums.length) return null
  return nums.reduce((a, b) => a + b, 0) / nums.length
}

function marketConditionFromMoi(moi: number | null): MarketCondition | null {
  if (moi === null) return null
  // Boundary values fall into the looser (higher-supply) band.
  if (moi < 2) return 'strong_seller'
  if (moi < 4) return 'seller'
  if (moi < 6) return 'balanced'
  if (moi < 8) return 'buyer'
  return 'strong_buyer'
}

function formatMoneyPlain(n: number | null): string {
  if (n === null) return 'unavailable'
  if (n >= 1_000_000) {
    const m = n / 1_000_000
    return `$${m % 1 === 0 ? m.toFixed(0) : m.toFixed(1)} million`
  }
  return `$${Math.round(n).toLocaleString('en-US')}`
}

/** Data-driven plain-English summary at roughly a 7th-grade reading level. */
export function buildMarketInterpretation(
  place: string,
  stats: Pick<
    CountyStatsResult,
    | 'activeInventory'
    | 'soldPerMonth'
    | 'monthsOfInventory'
    | 'marketCondition'
    | 'medianSalesPrice'
    | 'avgDom'
    | 'priceTrend'
    | 'newListings'
    | 'absorptionRate'
    | 'listPriceSqft'
    | 'soldPriceSqft'
    | 'saleToListRatio'
    | 'aboveAskingPct'
    | 'belowAskingPct'
  >,
  options?: { paceMonths?: 3 | 12; omitSupplyNarrative?: boolean },
): string {
  const active = stats.activeInventory.current
  const soldMo = stats.soldPerMonth.current
  const moi = stats.monthsOfInventory.current
  const condition = stats.marketCondition
  const medSold = stats.medianSalesPrice.current
  const dom = stats.avgDom.current
  const absorption = stats.absorptionRate.current

  const conditionLabel =
    condition === 'strong_seller'
      ? "a strong seller's market"
      : condition === 'seller'
        ? "a seller's market"
        : condition === 'buyer'
          ? "a buyer's market"
          : condition === 'strong_buyer'
            ? "a strong buyer's market"
            : condition === 'balanced'
              ? 'a balanced market'
              : 'hard to call'

  const parts: string[] = []

  parts.push(
    `Right now in ${place}, there ${active === 1 ? 'is' : 'are'} ${(
      active ?? 0
    ).toLocaleString('en-US')} home${active === 1 ? '' : 's'} for sale.`
  )

  const paceMonths = options?.paceMonths === 12 ? '12 months' : 'three months'
  if (soldMo !== null) {
    const paceCount = Number.isInteger(soldMo) ? String(Math.round(soldMo)) : soldMo.toFixed(1)
    const paceHomes = soldMo === 1 ? 'home' : 'homes'
    parts.push(
      `Buyers have been closing about ${paceCount} ${paceHomes} a month over the last ${paceMonths}.`
    )
  }

  if (!options?.omitSupplyNarrative && moi !== null) {
    parts.push(
      `At that pace, it would take about ${moi} month${
        moi === 1 ? '' : 's'
      } to sell everything currently listed. That is ${conditionLabel}.`
    )
  }

  if (medSold !== null) {
    parts.push(`The typical sold price is ${formatMoneyPlain(medSold)}.`)
  }
  const ratio = stats.saleToListRatio.current
  const abovePct = stats.aboveAskingPct
  const belowPct = stats.belowAskingPct
  if (ratio !== null || abovePct !== null) {
    const sentences: string[] = []
    if (ratio !== null) {
      sentences.push(
        `The typical closed sale went for about ${ratio}% of its final list price.`
      )
    }
    if (abovePct !== null) {
      const belowBit =
        belowPct !== null ? ` and ${Math.round(belowPct)}% sold below their own list price` : ''
      sentences.push(
        `${Math.round(abovePct)}% of those sales closed above their own list price${belowBit}.`
      )
    }
    parts.push(sentences.join(' '))
  }

  if (dom !== null) {
    parts.push(
      `Once a home goes under contract and closes, it has usually been on the market about ${Math.round(dom)} day${
        Math.round(dom) === 1 ? '' : 's'
      }.`
    )
  }

  const pricePct = stats.priceTrend.pctChange
  if (pricePct !== null) {
    if (pricePct > 2) {
      parts.push(
        `Sold prices over the last three months are up about ${pricePct}% compared with the three months before that.`
      )
    } else if (pricePct < -2) {
      parts.push(
        `Sold prices over the last three months are down about ${Math.abs(pricePct)}% compared with the three months before that.`
      )
    } else {
      parts.push('Sold prices over the last three months are about the same as the three months before that.')
    }
  }

  const newL = stats.newListings.current
  if (newL !== null && soldMo !== null) {
    if (newL > soldMo * 1.15) {
      parts.push(
        `More homes are coming on the market (${newL} new in the last 30 days) than are selling each month, so inventory may keep growing.`
      )
    } else if (newL < soldMo * 0.85) {
      parts.push(
        `Fewer homes are coming on (${newL} new in the last 30 days) than are selling each month, so the market may tighten.`
      )
    } else {
      parts.push(
        `New listings (${newL} in the last 30 days) are roughly keeping up with sales, so inventory is fairly steady.`
      )
    }
  }

  if (!options?.omitSupplyNarrative && absorption !== null) {
    parts.push(
      `About ${round1(absorption)}% of today's active inventory is selling each month (the absorption rate).`
    )
  }

  const listPsf = stats.listPriceSqft.current
  const soldPsf = stats.soldPriceSqft.current
  if (listPsf !== null && soldPsf !== null) {
    parts.push(
      `Asking prices average about $${Math.round(listPsf).toLocaleString('en-US')} per square foot, while recent sales average about $${Math.round(soldPsf).toLocaleString('en-US')} per square foot.`
    )
  }

  return parts.join(' ')
}

/** Sync active inventory + derived MOI with the search/map polygon count. */
export function applyClubHeadlineToMarketStats(
  result: CountyStatsResult,
  headline: { activeCount: number; medianListPrice?: number | null }
): void {
  if (!Number.isFinite(headline.activeCount) || headline.activeCount < 0) return

  const activeCount = Math.round(headline.activeCount)
  result.activeInventory = { ...result.activeInventory, current: activeCount }
  if (headline.medianListPrice != null && Number.isFinite(headline.medianListPrice)) {
    result.medianListPrice = {
      ...result.medianListPrice,
      current: Math.round(headline.medianListPrice),
    }
  }

  const soldLast12 = result.closedSales.current
  const pace = soldLast12 != null && soldLast12 > 0 ? soldLast12 / 12 : null
  const moiCurrent = pace != null && pace > 0 ? round1(activeCount / pace) : null
  result.monthsOfInventory = { ...result.monthsOfInventory, current: moiCurrent }

  const absorptionCurrent =
    activeCount > 0 && pace != null ? round1((pace / activeCount) * 100) : null
  result.absorptionRate = { ...result.absorptionRate, current: absorptionCurrent }
  // Club inventory stats already use the same residential/condo set for sold +
  // active; overlaying the live listings count keeps MOI and condition aligned.
  result.marketCondition = marketConditionFromMoi(moiCurrent)
  result.interpretation = buildMarketInterpretation(result.county, result, {
    paceMonths: 12,
  })
}

interface FetchStats {
  neighborhood: string
  monthlyChange: PeriodAvgStats
  threeMonthChange: PeriodAvgStats
  yoyChange: PeriodAvgStats
}
type FetchStatsReturn = Array<FetchStats>
interface WidgetsReturn {}
interface PeriodAvgStats {
  change: number
  avgCurrent: number
  avgPrevious: number
}
export default class StatsService {
  constructor(
    private repliers: RepliersListings,
    private data: DataCommunities
  ) {}
  getSum<T extends string>(
    records: Record<string, Record<T, number>> | undefined,
    field: T
  ) {
    if (!records) {
      return 0
    }
    let sum = 0
    for (const v of Object.values(records)) {
      sum += v[field]
    }
    return sum
  }
  @cached('widgets', config.cache.statswidget.ttl_ms)
  async widgets(
    params: StatsWidgetsDto
  ): Promise<WidgetsReturn | Cached<WidgetsReturn>> {
    const periods = {
      month: dayjs()
        .utc()
        .subtract(1, 'month')
        .format(RplDateFormatter) as RplDateFormat,
      threeMonths: dayjs()
        .utc()
        .subtract(3, 'month')
        .format(RplDateFormatter) as RplDateFormat,
      year: dayjs()
        .utc()
        .subtract(1, 'year')
        .format(RplDateFormatter) as RplDateFormat,
      historyMinDate: dayjs()
        .utc()
        .subtract(params.historyMonthsCount, 'month')
        .startOf('month')
        .format(RplDateFormatter) as RplDateFormat
    }
    const months = _.range(0, params.historyMonthsCount).map((i) => {
      return dayjs()
        .utc()
        .subtract(i, 'month')
        .startOf('month')
        .format('YYYY-MM') as RplMonthFormat
    })
    const { map, area, city, neighborhood, community } = params
    const district =
      0 < community?.length ? this.getDistrictIds(community) : params.district
    const widgetParams = {
      map,
      class: params.class,
      area,
      city,
      neighborhood,
      district,
      listings: false,
      type: [RplType.Sale]
    }
    const statParams = {
      ...widgetParams,
      statistics:
        'avg-soldPrice,med-soldPrice,sum-soldPrice,avg-daysOnMarket,med-daysOnMarket',
      status: [RplStatus.U]
    }
    const [
      monthResult,
      threeMonthResult,
      yearResult,
      activeResult,
      newResult,
      soldPerMonthResult
    ] = await Promise.all([
      this.repliers.search({
        ...statParams,
        minSoldDate: periods.month,
        statistics: statParams.statistics + ',grp-30-days'
      }),
      this.repliers.search({
        ...statParams,
        minSoldDate: periods.threeMonths,
        statistics: statParams.statistics + ',grp-90-days'
      }),
      this.repliers.search({
        ...statParams,
        minSoldDate: periods.year,
        statistics: statParams.statistics + ',grp-365-days'
      }),
      this.repliers.search({
        ...widgetParams,
        status: [RplStatus.A]
      }),
      this.repliers.search({
        ...widgetParams,
        minListDate: periods.historyMinDate,
        statistics: 'cnt-new,grp-mth',
        status: [RplStatus.A, RplStatus.U]
      }),
      this.repliers.search({
        ...statParams,
        minSoldDate: periods.historyMinDate,
        statistics: statParams.statistics + ',grp-mth'
      })
    ])
    const newListingsCount = months.reduce(
      (
        acc: Record<
          RplMonthFormat,
          {
            value: number | undefined
          }
        >,
        month
      ) => {
        acc[month] = {
          value: newResult.statistics.new.mth[month]?.count
        }
        return acc
      },
      {}
    )
    const soldPerMonthCount = months.reduce(
      (
        acc: Record<
          RplMonthFormat,
          {
            value: number | undefined
          }
        >,
        month
      ) => {
        acc[month] = {
          value: soldPerMonthResult.statistics.soldPrice.mth[month]?.count
        }
        return acc
      },
      {}
    )
    const soldPerMonthMoment = months.reduce(
      (acc: Record<RplMonthFormat, StatsMoment>, month) => {
        acc[month] = {
          avg: soldPerMonthResult.statistics.soldPrice.mth[month]?.avg || 0,
          med: soldPerMonthResult.statistics.soldPrice.mth[month]?.med || 0
        }
        return acc
      },
      {}
    )
    const domMoment = months.reduce(
      (acc: Record<RplMonthFormat, StatsMoment>, month) => {
        acc[month] = {
          avg: soldPerMonthResult.statistics.daysOnMarket.mth[month]?.avg || 0,
          med: soldPerMonthResult.statistics.daysOnMarket.mth[month]?.med || 0
        }
        return acc
      },
      {}
    )
    const result = {
      area,
      city,
      neighborhood,
      community,
      class: params.class,
      district,
      widgets: {
        sold: {
          prices: {
            month: {
              avg: monthResult.statistics.soldPrice.avg,
              med: monthResult.statistics.soldPrice.med
            },
            threeMonth: {
              avg: threeMonthResult.statistics.soldPrice.avg,
              med: threeMonthResult.statistics.soldPrice.med
            },
            year: {
              avg: yearResult.statistics.soldPrice.avg,
              med: yearResult.statistics.soldPrice.med
            },
            mth: {
              ...soldPerMonthMoment
            }
          },
          volume: {
            month: {
              value: monthResult.statistics.soldPrice.sum
            },
            threeMonth: {
              value: threeMonthResult.statistics.soldPrice.sum
            },
            year: {
              value: yearResult.statistics.soldPrice.sum
            }
          },
          count: {
            month: {
              value: monthResult.count
            },
            threeMonth: {
              value: threeMonthResult.count
            },
            year: {
              value: yearResult.count
            },
            mth: {
              ...soldPerMonthCount
            }
          },
          dom: {
            month: {
              avg: monthResult.statistics.daysOnMarket.avg,
              med: monthResult.statistics.daysOnMarket.med
            },
            threeMonth: {
              avg: threeMonthResult.statistics.daysOnMarket.avg,
              med: threeMonthResult.statistics.daysOnMarket.med
            },
            year: {
              avg: yearResult.statistics.daysOnMarket.avg,
              med: yearResult.statistics.daysOnMarket.med
            },
            mth: {
              ...domMoment
            }
          }
        },
        active: {
          count: {
            value: activeResult.count
          }
        },
        new: {
          count: {
            mth: {
              ...newListingsCount
            }
          }
        }
      }
    }
    return result
  }
  calcPeriodAvg(
    stats: RplListingsSearchResponse,
    key: RplRollingPeriodName,
    currPeriodStart: string,
    prevPeriodStart: string
  ): PeriodAvgStats {
    const today = dayjs().utc().format(RplDateFormatter)
    const avgCurrPeriod = `${currPeriodStart}_${today}`
    const avgPrevPeriod = `${prevPeriodStart}_${currPeriodStart}`
    debug({
      stats,
      avgCurrPeriod,
      avgPrevPeriod,
      key
    })
    debug(
      `stats.statistics.soldPrice[${key}]:`,
      stats.statistics.soldPrice[key]
    )
    const avgCurr = stats.statistics.soldPrice[key][avgCurrPeriod]!.avg
    const avgPrev = stats.statistics.soldPrice[key][avgPrevPeriod]!.avg
    let change: number
    // If no data for prev or curr month, than treat it as no-change
    if (avgPrev === 0 || avgCurr === 0) {
      change = 0
    } else {
      change = Math.round((avgCurr / avgPrev - 1) * 100)
    }
    return {
      change,
      avgCurrent: avgCurr,
      avgPrevious: avgPrev
    }
  }
  @cached('stats', config.cache.neighborhoodsranking.ttl_ms)
  async fetchStats(
    params: Pick<StatsNeighborhoodsrankingDto, 'class'>
  ): Promise<FetchStatsReturn | Cached<FetchStatsReturn>> {
    const nbList = Object.entries(this.data.communities)
    return Promise.all(
      nbList.map(async ([neighborhood, district]) => {
        //listings?listings=false&statistics=avg-soldPrice%2Cgrp-mth&type=sale&status=U&class=condo&minSoldDate=2023-03-13&city=Ottawa&district=1001&district=1002
        const statsParams = {
          listings: false,
          type: [RplType.Sale],
          status: [RplStatus.U],
          class: params.class,
          // city: [params.city],
          district
        }
        const monthStats = await this.repliers.search({
          ...statsParams,
          statistics: 'avg-soldPrice,grp-30-days',
          minSoldDate: dayjs()
            .utc()
            .subtract(60, 'days')
            .format(RplDateFormatter) as RplDateFormat
        })
        const quartalStats = await this.repliers.search({
          ...statsParams,
          statistics: 'avg-soldPrice,grp-90-days',
          minSoldDate: dayjs()
            .utc()
            .subtract(180, 'days')
            .format(RplDateFormatter) as RplDateFormat
        })
        const yearStats = await this.repliers.search({
          ...statsParams,
          statistics: 'avg-soldPrice,grp-365-days',
          minSoldDate: dayjs()
            .utc()
            .subtract(2, 'year')
            .format(RplDateFormatter) as RplDateFormat
        })

        // debug("RAW response for neighborghood %s - %j", neighborhood, singleStat);

        const lastMonth = dayjs()
          .utc()
          .subtract(30, 'days')
          .format(RplDateFormatter)
        const lastMonthPrev = dayjs()
          .utc()
          .subtract(60, 'days')
          .format(RplDateFormatter)
        const last3Month = dayjs()
          .utc()
          .subtract(90, 'days')
          .format(RplDateFormatter)
        const last3MonthPrev = dayjs()
          .utc()
          .subtract(180, 'days')
          .format(RplDateFormatter)
        const lastYear = dayjs()
          .utc()
          .subtract(365, 'days')
          .format(RplDateFormatter)
        const lastYearPrev = dayjs()
          .utc()
          .subtract(730, 'days')
          .format(RplDateFormatter)
        const {
          change: lastMonthChange,
          avgCurrent: lastMonthAvgCurr,
          avgPrevious: lastMonthAvgPrev
        } = this.calcPeriodAvg(
          monthStats,
          'grp-30-days',
          lastMonth,
          lastMonthPrev
        )
        const {
          change: last3MonthChange,
          avgCurrent: last3MonthAvgCurr,
          avgPrevious: last3MonthAvgPrev
        } = this.calcPeriodAvg(
          quartalStats,
          'grp-90-days',
          last3Month,
          last3MonthPrev
        )
        const {
          change: lastYearChange,
          avgCurrent: lastYearAvgCurr,
          avgPrevious: lastYearAvgPrev
        } = this.calcPeriodAvg(
          yearStats,
          'grp-365-days',
          lastYear,
          lastYearPrev
        )
        return {
          neighborhood,
          monthlyChange: {
            change: lastMonthChange,
            avgCurrent: lastMonthAvgCurr,
            avgPrevious: lastMonthAvgPrev
          },
          threeMonthChange: {
            change: last3MonthChange,
            avgCurrent: last3MonthAvgCurr,
            avgPrevious: last3MonthAvgPrev
          },
          yoyChange: {
            change: lastYearChange,
            avgCurrent: lastYearAvgCurr,
            avgPrevious: lastYearAvgPrev
          }
        }
      })
    )
  }
  getDistrictIds(community: string) {
    return this.data.communities[community] || []
  }
  getCommunities(params: StatsCommunitiesDto) {
    if (!params.districtId) {
      return this.data.communities
    }
    const community = this.data.revComunities[params.districtId]
    if (community && this.data.communities[community]) {
      return {
        [community]: this.data.communities[community]
      }
    }
    return undefined
  }

  /**
   * Core market-stats computation for any geographic scope.
   * Never cached directly — callers decide caching based on filter presence.
   */
  private async _computeMarketStats(
    displayName: string,
    slug: string,
    scope: MarketStatsScope,
    scopeKind: 'county' | 'city' | 'segment' | 'club' = 'county'
  ): Promise<CountyStatsResult> {
    const now = dayjs().utc()
    // Last complete calendar month. Both closed-date bounds are required so
    // grp-mth buckets by closing month and the partial current month is excluded.
    const lastFullMonth = now.subtract(1, 'month')
    const closedWindowEnd = lastFullMonth.endOf('month').format(RplDateFormatter) as RplDateFormat
    const closedWindowStart = lastFullMonth
      .subtract(11, 'month')
      .startOf('month')
      .format(RplDateFormatter) as RplDateFormat
    const priorClosedWindowEnd = lastFullMonth
      .subtract(12, 'month')
      .endOf('month')
      .format(RplDateFormatter) as RplDateFormat
    const priorClosedWindowStart = lastFullMonth
      .subtract(23, 'month')
      .startOf('month')
      .format(RplDateFormatter) as RplDateFormat
    // New listings cannot be compared year over year: Repliers drops expired and
    // canceled listings, so an older window undercounts. The card is the last
    // 30 days. The prior value is the 30 days immediately before that window.
    // minListDate and maxListDate are both inclusive, so the prior window ends
    // the day before the current window starts and the boundary day is not counted twice.
    const newListingsCurrentMin = now.subtract(30, 'day').format(RplDateFormatter) as RplDateFormat
    const newListingsCurrentMax = now.format(RplDateFormatter) as RplDateFormat
    const newListingsPriorMax = now.subtract(31, 'day').format(RplDateFormatter) as RplDateFormat
    const newListingsPriorMin = now.subtract(60, 'day').format(RplDateFormatter) as RplDateFormat
    const historyStart = closedWindowStart

    // A polygon is the whole geography. Named city/neighborhood filters AND
    // with it in Repliers and shrink the club to a handful of mismatched names.
    const namedGeo = scope.map
      ? { map: scope.map }
      : {
          ...(scope.area?.length ? { area: scope.area.map(mlsPlaceName) } : {}),
          ...(scope.city?.length ? { city: scope.city.map(mlsPlaceName) } : {}),
          ...(scope.neighborhood?.length ? { neighborhood: scope.neighborhood } : {}),
          ...(scope.zip?.length ? { zip: scope.zip } : {}),
          ...(scope.locationId?.length ? { locationId: scope.locationId } : {}),
        }
    const base: Record<string, unknown> = {
      listings: false,
      type: [RplType.Sale],
      ...namedGeo,
      ...(scope.minPrice != null ? { minPrice: scope.minPrice } : {}),
      ...(scope.maxPrice != null ? { maxPrice: scope.maxPrice } : {}),
      ...(scope.propertyClass?.length ? { class: scope.propertyClass } : {}),
      ...(scope.style?.length
        ? { style: scope.style }
        : { propertyType: MARKET_STATS_PROPERTY_TYPES }),
    }
    // Large polygons blow past URL limits on GET. POST puts `map` in the body.
    const search = (params: Record<string, unknown>) =>
      this.repliers.search({ ...base, ...params } as any, Boolean(scope.map))

    // Rule 1: status=U&lastStatus=Sld is the most accurate filter for sold price stats.
    // Rule 2: every sold query sets both minClosedDate and maxClosedDate.
    // soldDate is the contract date. Repliers groups grp-mth by soldDate unless
    // the closed-date bounds are present, in which case buckets are closing months.
    // The window always ends on the last full month.
    const soldStats =
      'avg-soldPrice,med-soldPrice,sum-soldPrice,med-daysOnMarket,med-priceSqft,med-listPrice,pct-aboveBelowList'
    const soldBase = {
      ...base,
      statistics: soldStats,
      status: [RplStatus.U],
      lastStatus: 'Sld',
    }

    const [
      activeResult,
      underContractResult,
      soldCurrentYear,
      soldPriorYear,
      newCurrentMonth,
      newPriorMonth,
      soldMonthly,
      newMonthly,
    ] = await Promise.all([
      // For-sale inventory: Active + Coming Soon. Never Pending / Active Under Contract
      // so months of supply matches search defaults and How It Compares.
      search({
        standardStatus: [RplStandardStatus.Active, RplStandardStatus.ComingSoon],
        statistics: 'med-listPrice,avg-listPrice,med-priceSqft',
      }),
      // Under contract: Active Under Contract + Pending (excluded from for-sale above).
      search({
        standardStatus: [RplStandardStatus.ActiveUnderContract, RplStandardStatus.Pending],
        listings: false,
        resultsPerPage: 1,
      }),
      search({
        ...soldBase,
        minClosedDate: closedWindowStart,
        maxClosedDate: closedWindowEnd,
      }),
      search({
        ...soldBase,
        minClosedDate: priorClosedWindowStart,
        maxClosedDate: priorClosedWindowEnd,
      }),
      search({
        status: [RplStatus.A, RplStatus.U],
        minListDate: newListingsCurrentMin,
        maxListDate: newListingsCurrentMax,
      }),
      search({
        status: [RplStatus.A, RplStatus.U],
        minListDate: newListingsPriorMin,
        maxListDate: newListingsPriorMax,
      }),
      search({
        ...soldBase,
        minClosedDate: closedWindowStart,
        maxClosedDate: closedWindowEnd,
        statistics: soldStats + ',grp-mth',
      }),
      search({
        status: [RplStatus.A, RplStatus.U],
        minListDate: historyStart,
        statistics: 'cnt-new,grp-mth',
      }),
    ])

    const activeCount = activeResult.count ?? 0
    const closedCurrent = soldCurrentYear.count ?? 0
    const closedPrior = soldPriorYear.count ?? 0

    const medPriceCurrent: number | null =
      (soldCurrentYear as any).statistics?.soldPrice?.med ?? null
    const medPricePrior: number | null =
      (soldPriorYear as any).statistics?.soldPrice?.med ?? null
    const medDomCurrent: number | null =
      (soldCurrentYear as any).statistics?.daysOnMarket?.med ?? null
    const medDomPrior: number | null =
      (soldPriorYear as any).statistics?.daysOnMarket?.med ?? null
    const dollarVolCurrent: number | null =
      (soldCurrentYear as any).statistics?.soldPrice?.sum ?? null
    const dollarVolPrior: number | null =
      (soldPriorYear as any).statistics?.soldPrice?.sum ?? null

    // med-priceSqft → statistics.sqft.medPriceLow (Boca sold and active both $354).
    const soldPsfCurrent = readMedPriceSqft((soldCurrentYear as any).statistics)
    const soldPsfPrior = readMedPriceSqft((soldPriorYear as any).statistics)

    // List price of the homes that sold — same query as med-soldPrice.
    // Dividing by today's active median list mixes two different sets of homes
    // (Boca: $659k sold / $575k active ≈ 115%, which those sales did not do).
    const medListFromSoldCurrent: number | null =
      (soldCurrentYear as any).statistics?.listPrice?.med ?? null
    // Each closed sale vs its own list price. Repliers returns the share above
    // and below list (Boca, last 12 closed months: above 7, below 82).
    const aboveBelow = readAboveBelowList((soldCurrentYear as any).statistics)

    const medListCurrent: number | null =
      (activeResult as any).statistics?.listPrice?.med ?? null
    const listPsfCurrent = readMedPriceSqft((activeResult as any).statistics)

    const newCurrent = (newCurrentMonth.count ?? 0) as number
    const newPrior = (newPriorMonth.count ?? 0) as number

    // 12 complete closing months, newest first, ending at the last full month.
    const monthKeys = _.range(0, 12).map(
      (i) => lastFullMonth.subtract(i, 'month').format('YYYY-MM') as RplMonthFormat
    )
    const soldMth = (soldMonthly as any).statistics?.soldPrice?.mth ?? {}
    const domMth = (soldMonthly as any).statistics?.daysOnMarket?.mth ?? {}
    const soldMonthlyStats = (soldMonthly as any).statistics
    const newMth = (newMonthly as any).statistics?.new?.mth ?? {}

    const timeline: MarketTimelineMonth[] = [...monthKeys].reverse().map((month) => {
      const monthlyPsf = readMonthlyMedPriceSqft(soldMonthlyStats, month)
      return {
        month,
        newListings: newMth[month]?.count ?? null,
        soldCount: soldMth[month]?.count ?? null,
        medianSoldPrice: soldMth[month]?.med != null ? Math.round(soldMth[month].med) : null,
        avgDom: domMth[month]?.med != null ? Math.round(domMth[month].med) : null,
        soldPriceSqft: monthlyPsf != null ? Math.round(monthlyPsf) : null,
      }
    })

    // Homes sold per month over previous 3 complete months
    const last3 = monthKeys.slice(0, 3) // most recent complete → 3 months ago
    const prior3 = monthKeys.slice(3, 6)
    const soldCountsLast3 = last3
      .map((m) => soldMth[m]?.count)
      .filter((n: number | undefined): n is number => typeof n === 'number')
    const soldCountsPrior3 = prior3
      .map((m) => soldMth[m]?.count)
      .filter((n: number | undefined): n is number => typeof n === 'number')
    const soldPerMonthCurrent = avg(soldCountsLast3)
    const soldPerMonthPrior = avg(soldCountsPrior3)

    // Months of supply = Active+Coming Soon ÷ sold-per-month (3-month pace)
    const moiCurrent =
      soldPerMonthCurrent && soldPerMonthCurrent > 0
        ? round1(activeCount / soldPerMonthCurrent)
        : null
    // No prior months of supply or absorption: Repliers has no past
    // inventory count, and today's inventory over an older sales pace is not
    // a real past value.

    // Absorption rate = sold-per-month ÷ for-sale inventory × 100
    const absorptionCurrent =
      activeCount > 0 && soldPerMonthCurrent != null
        ? round1((soldPerMonthCurrent / activeCount) * 100)
        : null

    // Price trend: avg of monthly medians last 3 vs prior 3
    const medLast3 = last3
      .map((m) => soldMth[m]?.med)
      .filter((n: number | undefined): n is number => typeof n === 'number' && n > 0)
    const medPrior3 = prior3
      .map((m) => soldMth[m]?.med)
      .filter((n: number | undefined): n is number => typeof n === 'number' && n > 0)
    const priceTrendCurrent = avg(medLast3)
    const priceTrendPrior = avg(medPrior3)

    // Sale-to-list = median sold ÷ median list of the same closed sales.
    const saleToListCurrent =
      medPriceCurrent != null && medListFromSoldCurrent != null && medListFromSoldCurrent > 0
        ? round1((medPriceCurrent / medListFromSoldCurrent) * 100)
        : null

    const marketCondition = marketConditionFromMoi(moiCurrent)

    const result: CountyStatsResult = {
      county: displayName,
      countySlug: slug,
      scope: scopeKind,
      activeInventory: makeMetric(activeCount, null),
      underContract: makeMetric(underContractResult.count ?? 0, null),
      avgDom: makeMetric(
        medDomCurrent !== null ? Math.round(medDomCurrent) : null,
        medDomPrior !== null ? Math.round(medDomPrior) : null
      ),
      medianSalesPrice: makeMetric(
        medPriceCurrent !== null ? Math.round(medPriceCurrent) : null,
        medPricePrior !== null ? Math.round(medPricePrior) : null
      ),
      newListings: makeMetric(newCurrent, newPrior),
      closedSales: makeMetric(closedCurrent, closedPrior),
      dollarVolume: makeMetric(
        dollarVolCurrent !== null ? Math.round(dollarVolCurrent) : null,
        dollarVolPrior !== null ? Math.round(dollarVolPrior) : null
      ),
      monthsOfInventory: makeMetric(moiCurrent, null),
      soldPerMonth: makeMetric(
        soldPerMonthCurrent !== null ? Math.round(soldPerMonthCurrent) : null,
        soldPerMonthPrior !== null ? Math.round(soldPerMonthPrior) : null
      ),
      absorptionRate: makeMetric(absorptionCurrent, null),
      medianListPrice: makeMetric(
        medListCurrent !== null ? Math.round(medListCurrent) : null,
        null
      ),
      priceTrend: makeMetric(
        priceTrendCurrent !== null ? Math.round(priceTrendCurrent) : null,
        priceTrendPrior !== null ? Math.round(priceTrendPrior) : null
      ),
      listPriceSqft: makeMetric(
        listPsfCurrent !== null ? Math.round(listPsfCurrent) : null,
        null
      ),
      soldPriceSqft: makeMetric(
        soldPsfCurrent !== null ? Math.round(soldPsfCurrent) : null,
        soldPsfPrior !== null ? Math.round(soldPsfPrior) : null
      ),
      saleToListRatio: makeMetric(saleToListCurrent, null),
      aboveAskingPct: aboveBelow.above,
      belowAskingPct: aboveBelow.below,
      marketCondition,
      timeline,
      interpretation: '',
      updatedAt: now.toISOString(),
    }

    result.interpretation = buildMarketInterpretation(displayName, result)
    return result
  }

  private async _computeCountyStats(
    countyName: string,
    countySlug: string,
    propertyClass?: string[],
    style?: string[],
    extras?: Pick<MarketStatsScope, 'neighborhood' | 'minPrice'>
  ): Promise<CountyStatsResult> {
    return this._computeMarketStats(
      countyName,
      countySlug,
      {
        area: [countyName],
        propertyClass,
        style,
        neighborhood: extras?.neighborhood,
        minPrice: extras?.minPrice,
      },
      extras?.neighborhood?.length || extras?.minPrice != null ? 'segment' : 'county'
    )
  }

  private async persistMarketStats<T>(
    key: string,
    staleKey: string,
    result: T,
    freshTtl: number,
  ): Promise<void> {
    const cache = clubMarketStatsCache()
    await withTimeout(
      cache.set(key, result, freshTtl),
      CACHE_IO_TIMEOUT_MS,
      undefined,
      'market stats cache set',
    )
    void withTimeout(
      cache.set(staleKey, result, CLUB_STATS_STALE_TTL_MS),
      CACHE_IO_TIMEOUT_MS,
      undefined,
      'market stats stale cache set',
    )
  }

  private refreshMarketStatsCached<T>(
    key: string,
    staleKey: string,
    freshTtl: number,
    compute: () => Promise<T>,
  ): void {
    void (async () => {
      try {
        const result = await compute()
        await this.persistMarketStats(key, staleKey, result, freshTtl)
      } catch (err) {
        debug(
          'market stats background refresh failed for %s: %s',
          key,
          err instanceof Error ? err.message : err,
        )
      }
    })()
  }

  /**
   * Fresh Keyv entry + long-lived lastGood. On fresh miss, serve stale
   * immediately and refresh in the background so dashboards never block on
   * a cold 8-way Repliers fan-out when cron/warm has run before.
   */
  private async marketStatsCached<T = CountyStatsResult>(
    key: string,
    freshTtl: number,
    compute: () => Promise<T>,
  ): Promise<T> {
    const staleKey = `${key}:lastGood`
    const cache = clubMarketStatsCache()
    const hit = await withTimeout(
      cache.get<T>(key),
      CACHE_IO_TIMEOUT_MS,
      undefined,
      'market stats cache get',
    )
    if (hit) return hit
    const stale = await withTimeout(
      cache.get<T>(staleKey),
      CACHE_IO_TIMEOUT_MS,
      undefined,
      'market stats stale cache get',
    )
    if (stale) {
      this.refreshMarketStatsCached(key, staleKey, freshTtl, compute)
      return stale
    }
    try {
      const result = await compute()
      await this.persistMarketStats(key, staleKey, result, freshTtl)
      return result
    } catch (err) {
      if (err instanceof ApiError && err.status === 429 && stale) {
        debug('marketStatsCached 429 — serving last good for %s', key)
        return stale
      }
      throw err
    }
  }

  async countyStatsAll(
    countyName: string,
    countySlug: string
  ): Promise<CountyStatsResult | Cached<CountyStatsResult>> {
    return this.marketStatsCached(
      `county:${placeKeyVersion(countyName)}${countySlug}`,
      CITY_COUNTY_STATS_TTL_MS,
      () => this._computeCountyStats(countyName, countySlug),
    )
  }

  // Public entry point: routes filtered calls directly to Repliers (no cache),
  // unfiltered calls through the 24h @cached wrapper.
  async countyStats(
    countyName: string,
    countySlug: string,
    propertyClass?: string[],
    style?: string[],
    extras?: Pick<MarketStatsScope, 'neighborhood' | 'minPrice'>
  ): Promise<CountyStatsResult | Cached<CountyStatsResult>> {
    const hasFilter =
      !!(propertyClass?.length || style?.length || extras?.neighborhood?.length || extras?.minPrice != null)
    if (!hasFilter) {
      return this.countyStatsAll(countyName, countySlug)
    }
    return this._computeCountyStats(countyName, countySlug, propertyClass, style, extras)
  }

  async cityStatsAll(
    cityName: string,
    citySlug: string
  ): Promise<CountyStatsResult | Cached<CountyStatsResult>> {
    return this.marketStatsCached(
      `city:${placeKeyVersion(cityName)}${citySlug}`,
      CITY_COUNTY_STATS_TTL_MS,
      () => this._computeMarketStats(cityName, citySlug, { city: [cityName] }, 'city'),
    )
  }

  async cityStats(
    cityName: string,
    citySlug: string,
    propertyClass?: string[],
    style?: string[],
    extras?: Pick<MarketStatsScope, 'neighborhood' | 'minPrice'>
  ): Promise<CountyStatsResult | Cached<CountyStatsResult>> {
    const hasFilter =
      !!(propertyClass?.length || style?.length || extras?.neighborhood?.length || extras?.minPrice != null)
    if (!hasFilter) {
      return this.cityStatsAll(cityName, citySlug)
    }
    return this._computeMarketStats(
      cityName,
      citySlug,
      {
        city: [cityName],
        propertyClass,
        style,
        neighborhood: extras?.neighborhood,
        minPrice: extras?.minPrice,
      },
      extras?.neighborhood?.length || extras?.minPrice != null ? 'segment' : 'city'
    )
  }

  /**
   * Club dashboard from the same homes as GET /clubs/slug/:slug/listings:
   * boundary search, subdivision/neighborhood scope, post-filter, address
   * dedupe. Active and sold are two cached listing searches (not the 8-way
   * statistics fan-out). A boundary edit changes the cache key.
   */
  async clubStats(club: ClubInventoryClub): Promise<CountyStatsResult> {
    const key = createHash('sha1')
      .update(
        JSON.stringify({
          slug: club.slug,
          boundary: club.boundary ?? null,
          excludeBoundary: club.excludeBoundary ?? null,
          filters: club.repliersFilters ?? null,
        }),
      )
      .digest('hex')
    return this.marketStatsCached(`club:inventory:v5:${key}`, CLUB_STATS_TTL_MS, () =>
      this._computeClubStatsFromInventory(club),
    )
  }

  private async _computeClubStatsFromInventory(
    club: ClubInventoryClub,
  ): Promise<CountyStatsResult> {
    const { loadClubMarketInventory, computeClubMarket } = await import(
      '../lib/clubMarketFromListings.js'
    )
    const inventory = await loadClubMarketInventory(club)
    const computed = computeClubMarket({
      active: inventory.active,
      sold: inventory.sold,
    })
    const result: CountyStatsResult = {
      county: club.name,
      countySlug: club.slug,
      scope: 'club',
      activeInventory: makeMetric(computed.activeCount, null),
      underContract: makeMetric(null, null),
      avgDom: makeMetric(computed.avgDom, computed.avgDomPrior),
      medianSalesPrice: makeMetric(computed.medianSold, computed.medianSoldPrior),
      newListings: makeMetric(computed.newListings, computed.newListingsPrior),
      closedSales: makeMetric(computed.sold12, computed.soldPrior12),
      dollarVolume: makeMetric(computed.dollarVolume, computed.dollarVolumePrior),
      monthsOfInventory: makeMetric(computed.moi, null),
      soldPerMonth: makeMetric(computed.soldPerMonth, computed.soldPerMonthPrior),
      absorptionRate: makeMetric(computed.absorption, null),
      medianListPrice: makeMetric(computed.medianListPrice, null),
      priceTrend: makeMetric(computed.priceTrend, computed.priceTrendPrior),
      listPriceSqft: makeMetric(computed.avgListPsf, null),
      soldPriceSqft: makeMetric(computed.avgSoldPsf, computed.avgSoldPsfPrior),
      saleToListRatio: makeMetric(computed.saleToList, null),
      aboveAskingPct: computed.aboveAskingPct,
      belowAskingPct: computed.belowAskingPct,
      marketCondition: marketConditionFromMoi(computed.moi),
      timeline: computed.timeline,
      interpretation: '',
      updatedAt: new Date().toISOString(),
    }
    result.interpretation = buildMarketInterpretation(club.name, result, {
      paceMonths: 12,
    })
    return result
  }

  /**
   * Buyer "room to negotiate" stats for a city, county or ZIP: sale vs first
   * asking price, days on market across relists, buyer financing, and a
   * starting-price band table. Homes only (same property types as the
   * dashboards), both MLS boards, last 6 complete closing months. 24h cache
   * with a long-lived lastGood copy, like the dashboards.
   */
  async buyerNegotiation(
    kind: 'city' | 'county' | 'zip',
    label: string,
    slug: string,
    scope: Pick<MarketStatsScope, 'area' | 'city' | 'zip'>,
  ): Promise<BuyerNegotiationStats> {
    return this.marketStatsCached<BuyerNegotiationStats>(
      `negotiation:v1:${kind}:${placeKeyVersion(label)}${slug}`,
      CITY_COUNTY_STATS_TTL_MS,
      () => this._computeBuyerNegotiation(label, scope),
    )
  }

  private async _computeBuyerNegotiation(
    label: string,
    scope: Pick<MarketStatsScope, 'area' | 'city' | 'zip'>,
  ): Promise<BuyerNegotiationStats> {
    const lastFullMonth = dayjs().utc().subtract(1, 'month')
    const months = _.range(NEGOTIATION_MONTHS - 1, -1, -1).map((i) =>
      lastFullMonth.subtract(i, 'month'),
    )
    const base: Record<string, unknown> = {
      type: [RplType.Sale],
      ...(scope.area?.length ? { area: scope.area.map(mlsPlaceName) } : {}),
      ...(scope.city?.length ? { city: scope.city.map(mlsPlaceName) } : {}),
      ...(scope.zip?.length ? { zip: scope.zip } : {}),
      propertyType: MARKET_STATS_PROPERTY_TYPES,
      status: [RplStatus.U],
      lastStatus: 'Sld',
    }
    const closedWindow = (start: dayjs.Dayjs, end: dayjs.Dayjs) => ({
      minClosedDate: start.startOf('month').format(RplDateFormatter),
      maxClosedDate: end.endOf('month').format(RplDateFormatter),
    })
    const page = (month: dayjs.Dayjs, pageNum: number) =>
      this.repliers.search({
        ...base,
        ...closedWindow(month, month),
        listings: true,
        resultsPerPage: NEGOTIATION_PAGE_SIZE,
        pageNum,
        fields: NEGOTIATION_FIELDS,
      } as any) as Promise<{ count?: number; numPages?: number; listings?: Record<string, unknown>[] }>

    const [financing, ...firstPages] = await Promise.all([
      this.repliers.search({
        ...base,
        ...closedWindow(months[0], months[months.length - 1]),
        listings: false,
        aggregates: 'raw.BuyerFinancing',
      } as any),
      ...months.map((m) => page(m, 1)),
    ])

    const rows: Record<string, unknown>[] = []
    let sampled = false
    for (let i = 0; i < months.length; i++) {
      const first = firstPages[i]
      rows.push(...(first.listings ?? []))
      const pages = Math.min(first.numPages ?? 1, NEGOTIATION_MAX_PAGES_PER_MONTH)
      if ((first.numPages ?? 1) > NEGOTIATION_MAX_PAGES_PER_MONTH) sampled = true
      // Extra pages one at a time: only busy counties need them.
      for (let p = 2; p <= pages; p++) {
        const next = await page(months[i], p)
        rows.push(...(next.listings ?? []))
      }
    }

    return summarizeNegotiation({
      scopeLabel: label,
      fromMonth: months[0].format('YYYY-MM'),
      toMonth: months[months.length - 1].format('YYYY-MM'),
      rows,
      sampled,
      financingCounts: (financing as any).aggregates?.raw?.BuyerFinancing,
    })
  }

  /**
   * Run market stats for any arbitrary scope (city/zip/area/locationId/style/class/price).
   * Never cached — callers choose their own caching strategy.
   */
  async computeMarketReport(
    label: string,
    slug: string,
    scope: MarketStatsScope,
  ): Promise<CountyStatsResult> {
    return this._computeMarketStats(label, slug, scope, 'segment')
  }
}

export interface ClubInventoryClub {
  name: string
  slug: string
  boundary?: unknown
  excludeBoundary?: unknown
  repliersFilters?: {
    map?: unknown
    city?: string[] | null
    neighborhood?: string[] | null
    area?: string[] | null
    zip?: string[] | null
  } | null
}
