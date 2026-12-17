/**
 * Home-value estimate = comps + owner's condition answer + last sale check.
 *
 * Backtested Dec 2026 on 530 sales in 33428 + 33025 (comps sold before each
 * sale only) and 233 photo-scored sales in 33186 / 33024 / 33025:
 *  - Condition: listings rated one photo-quality point above their neighbors
 *    sold ~5% higher, so each condition step moves the comps value 5%.
 *  - Last sale: the home's prior MLS sale, brought to today with the zip's
 *    median-price trend. Blending 75% comps / 25% last sale when the two are
 *    within 20% cut the median miss from 8.9% to 7.7%. When they are further
 *    apart the blend made it worse (13% vs 9%), so we keep comps alone and
 *    lower the confidence label one step.
 */

import { RplLastStatus, RplStatus } from '../types/repliers.js'
import { repliersListings } from './instances.js'
import type { ValueConfidenceLabel } from './cmaRange.js'

export const HOME_CONDITIONS = ['dated', 'average', 'updated', 'renovated'] as const
export type HomeCondition = (typeof HOME_CONDITIONS)[number]

/** Value change per condition answer, relative to a typical nearby sale. */
const CONDITION_FACTOR: Record<HomeCondition, number> = {
  dated: -0.05,
  average: 0,
  updated: 0.05,
  renovated: 0.1,
}

const LAST_SALE_WEIGHT = 0.25
const MAX_BLEND_GAP = 0.2
/** Prior sales older than this are too stale to check against (index from 2016). */
const MAX_LAST_SALE_YEARS = 10
/** A sale under 6 months old is usually this same listing cycle. */
const MIN_LAST_SALE_DAYS = 180
const MIN_INDEX_COUNT = 20
const MIN_SALE_PRICE = 20_000

export function conditionFactor(condition?: string): number {
  return CONDITION_FACTOR[condition as HomeCondition] ?? 0
}

export interface PriorSale {
  price: number
  /** Closing date, YYYY-MM-DD. */
  date: string
}

type HistoryRow = {
  type?: unknown
  lastStatus?: unknown
  soldPrice?: unknown
  soldDate?: unknown
  timestamps?: { closedDate?: unknown } | null
}

/** Newest closed sale at least 6 months and at most 10 years before `now`. */
export function pickPriorSale(rows: HistoryRow[], now: Date): PriorSale | null {
  let best: PriorSale | null = null
  for (const row of rows) {
    if (row.type !== 'Sale' || row.lastStatus !== RplLastStatus.Sld) continue
    const price = Number(row.soldPrice)
    if (!Number.isFinite(price) || price < MIN_SALE_PRICE) continue
    // Board 175 soldDate is the contract day; closedDate is the closing.
    const raw = String(row.timestamps?.closedDate || row.soldDate || '').slice(0, 10)
    const when = new Date(`${raw}T00:00:00Z`)
    if (!raw || Number.isNaN(when.getTime())) continue
    const days = (now.getTime() - when.getTime()) / 86_400_000
    if (days < MIN_LAST_SALE_DAYS || days > MAX_LAST_SALE_YEARS * 365.25) continue
    if (!best || raw > best.date) best = { price, date: raw }
  }
  return best
}

type YearBuckets = Record<string, { med?: number; count?: number }>

/**
 * Market change from the prior sale's year to now, from zip median sold
 * prices by year. Uses this year once it has enough sales, else last year.
 */
export function marketGrowth(years: YearBuckets, saleYear: number, now: Date): number | null {
  const base = years[String(saleYear)]
  if (!base?.med || (base.count ?? 0) < MIN_INDEX_COUNT) return null
  const thisYear = now.getUTCFullYear()
  const current = [thisYear, thisYear - 1]
    .map((y) => years[String(y)])
    .find((b) => b?.med && (b.count ?? 0) >= MIN_INDEX_COUNT)
  if (!current?.med) return null
  const growth = current.med / base.med
  return growth >= 0.5 && growth <= 3 ? growth : null
}

export interface BlendResult {
  value: number
  low: number
  high: number
  label: ValueConfidenceLabel
  lastSale: (PriorSale & { indexedValue: number; used: boolean }) | null
}

const DOWN: Record<ValueConfidenceLabel, ValueConfidenceLabel> = {
  high: 'medium',
  medium: 'low',
  low: 'low',
}

/**
 * Apply the condition answer to the comps value, then check it against the
 * indexed last sale. Range keeps its comps width, re-centered on the value.
 */
export function blendEstimate(input: {
  compsValue: number
  low: number
  high: number
  label: ValueConfidenceLabel
  condition?: string
  lastSale?: (PriorSale & { indexedValue: number }) | null
}): BlendResult {
  const factor = 1 + conditionFactor(input.condition)
  const comps = input.compsValue * factor
  let value = comps
  let label = input.label
  let lastSale: BlendResult['lastSale'] = null

  if (input.lastSale) {
    const gap = Math.abs(comps / input.lastSale.indexedValue - 1)
    const used = gap <= MAX_BLEND_GAP
    if (used) {
      value = (1 - LAST_SALE_WEIGHT) * comps + LAST_SALE_WEIGHT * input.lastSale.indexedValue
    } else {
      label = DOWN[label]
    }
    lastSale = { ...input.lastSale, used }
  }

  const scale = value / input.compsValue
  return {
    value: Math.round(value),
    low: Math.round(input.low * scale),
    high: Math.round(input.high * scale),
    label,
    lastSale,
  }
}

/** Prior MLS sale of this address, indexed to today. Null when unknown. */
export async function lookupLastSale(params: {
  streetNumber?: string
  streetName?: string
  streetSuffix?: string
  unitNumber?: string
  city?: string
  zip?: string
  styles?: string[]
  boardIds: number[]
  now?: Date
}): Promise<(PriorSale & { indexedValue: number }) | null> {
  if (!params.streetNumber || !params.streetName || !params.zip) return null
  const now = params.now ?? new Date()
  try {
    const history = await repliersListings.history({
      streetNumber: params.streetNumber,
      streetName: params.streetName,
      zip: params.zip,
      ...(params.city && { city: params.city }),
      ...(params.unitNumber && { unitNumber: params.unitNumber }),
      ...(params.streetSuffix && { streetSuffix: params.streetSuffix }),
    })
    const prior = pickPriorSale((history?.history ?? []) as HistoryRow[], now)
    if (!prior) return null

    const saleYear = Number(prior.date.slice(0, 4))
    const stats = (await repliersListings.search({
      boardId: params.boardIds,
      zip: [params.zip],
      type: 'sale',
      status: [RplStatus.U],
      lastStatus: [RplLastStatus.Sld],
      ...(params.styles?.length && { style: params.styles }),
      minClosedDate: `${saleYear}-01-01`,
      maxClosedDate: now.toISOString().slice(0, 10),
      statistics: 'med-soldPrice,grp-yr',
      listings: false,
    } as unknown as Parameters<typeof repliersListings.search>[0])) as {
      statistics?: { soldPrice?: { yr?: YearBuckets } }
    }
    const growth = marketGrowth(stats?.statistics?.soldPrice?.yr ?? {}, saleYear, now)
    if (!growth) return null
    return { ...prior, indexedValue: Math.round(prior.price * growth) }
  } catch {
    // The check is optional: comps alone still make an estimate.
    return null
  }
}

/**
 * A home that is for sale right now is valued mostly from its asking price,
 * like Ruuster's AVM. Backtest (2,047 Beaches sales Sep-Dec 2026): last list
 * price x 0.96 missed the sale by 2.6% (94% within 10%) vs 10.1% for comps;
 * 90% list-based + 10% comps 2.7%. Even the original list price x 0.95 missed
 * by only 3.7%.
 */
export const LIST_PRICE_WEIGHT = 0.9
export const SALE_TO_LIST = 0.96
/** Range around a list-based value; 94% of sales landed within 10%. */
const LIST_RANGE_PCT = 0.05

export function applyListPrice(
  blend: BlendResult,
  listPrice: number | null | undefined,
): BlendResult & { listPrice: number | null } {
  if (!listPrice || listPrice < MIN_SALE_PRICE) return { ...blend, listPrice: null }
  const value = Math.round(LIST_PRICE_WEIGHT * SALE_TO_LIST * listPrice + (1 - LIST_PRICE_WEIGHT) * blend.value)
  return {
    ...blend,
    value,
    low: Math.round(value * (1 - LIST_RANGE_PCT)),
    high: Math.round(value * (1 + LIST_RANGE_PCT)),
    label: 'high',
    listPrice,
  }
}

/** Asking price when this address is for sale now (active, either board). Null otherwise. */
export async function lookupActiveListPrice(params: {
  streetNumber?: string
  streetName?: string
  unitNumber?: string
  zip?: string
  boardIds: number[]
}): Promise<number | null> {
  if (!params.streetNumber || !params.streetName || !params.zip) return null
  try {
    const resp = (await repliersListings.search({
      boardId: params.boardIds,
      type: 'sale',
      status: [RplStatus.A],
      streetNumber: params.streetNumber,
      streetName: params.streetName,
      zip: params.zip,
      ...(params.unitNumber && { unitNumber: params.unitNumber }),
      resultsPerPage: 5,
      fields: 'mlsNumber,listPrice,address.unitNumber',
    } as unknown as Parameters<typeof repliersListings.search>[0])) as {
      listings?: Array<{ listPrice?: unknown; address?: { unitNumber?: unknown } }>
    }
    // Without a unit, a building address would match other units' listings.
    const rows = (resp?.listings ?? []).filter((l) => Boolean(params.unitNumber) || !l.address?.unitNumber)
    const price = Number(rows[0]?.listPrice)
    return Number.isFinite(price) && price > 0 ? price : null
  } catch {
    return null
  }
}
