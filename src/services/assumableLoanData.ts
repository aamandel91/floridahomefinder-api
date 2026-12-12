/**
 * Assumable loan data extraction + amortization helpers for PDP calculator.
 *
 * PrivateRemarks are parsed in-process only and never returned in API payloads.
 */

import _debug from 'debug'
import type RepliersListings from './repliers/listings.js'
import type { RplListingsSingle } from './repliers/listings.js'

const debug = _debug('repliers:services:assumableLoan')

export type LoanType = 'VA' | 'FHA' | 'Conventional' | 'Custom'

export type DetectionStatus = 'full' | 'partial' | 'manual'
export type Confidence = 'high' | 'medium' | 'low'
export type LoanDataSource = 'remarks' | 'estimated' | 'user-input'

export interface ParsedLoanInfo {
  loanType: LoanType | null
  interestRate: number | null
  currentBalance: number | null
  balanceIsApproximate: boolean
  originalTermMonths: number
  confidence: Confidence
  downPaymentPercent: number | null
}

export interface ReverseCalcParams {
  currentBalance: number | null
  interestRate: number | null
  monthsElapsed: number | null
  totalMonths?: number
}

export interface SaleHistory {
  soldDate: string | null
  soldPrice: number | null
  listPrice?: number | null
  lastStatus?: string | null
  type?: string | null
}

/** Lease / rental close statuses — not purchase events for loan estimation. */
const LEASE_STATUSES = new Set(['lsd', 'lse', 'leased'])

/**
 * True when a history row is a real purchase (not a lease / rent-like close).
 * Rejects Lsd/Lse and prices that look like monthly rent vs a home sale.
 */
export function isPurchaseSale(
  row: SaleHistory,
  opts: { listPrice?: number | null } = {},
): boolean {
  const status = (row.lastStatus || '').trim().toLowerCase()
  if (LEASE_STATUSES.has(status)) return false
  if ((row.type || '').toLowerCase() === 'lease') return false
  if (row.soldDate == null || row.soldPrice == null) return false
  if (row.soldPrice < 25_000) return false
  // Rent-like: sold near list when both are tiny vs a normal sale price.
  if (
    row.listPrice != null &&
    row.listPrice > 0 &&
    row.listPrice < 25_000 &&
    row.soldPrice <= row.listPrice * 1.2
  ) {
    return false
  }
  const subjectList = opts.listPrice
  if (subjectList != null && subjectList > 100_000 && row.soldPrice < subjectList * 0.05) {
    return false
  }
  return true
}

export interface LoanData {
  detectionStatus: DetectionStatus
  confidence: Confidence
  purchaseDate: string | null
  purchasePrice: number | null
  loanType: LoanType | null
  interestRate: number | null
  currentBalance: number | null
  originalLoanAmount: number | null
  downPaymentPercent: number | null
  monthsElapsed: number | null
  monthsRemaining: number | null
  originalTermMonths: number
  balanceIsApproximate: boolean
  dataSource: LoanDataSource
  /** Safe source flags only — never raw PrivateRemarks. */
  dataSources: Array<'listing_remarks' | 'purchase_history' | 'defaults'>
  warnings: string[]
}

export interface AssumableLoanResponse {
  isAssumable: boolean
  message?: string
  loanData?: LoanData
  listing?: {
    mlsNumber: string
    listPrice: number
    boardId: number
    address: {
      streetNumber?: string
      streetName?: string
      streetSuffix?: string
      city?: string
      state?: string
      zip?: string
    }
  }
}

type AddressLike = {
  streetNumber?: unknown
  streetName?: unknown
  city?: unknown
  zip?: unknown
  unitNumber?: unknown
  streetSuffix?: unknown
  state?: unknown
}

const DEFAULT_TERM_MONTHS = 360

function calendarMonthsBetween(fromIso: string, now: Date = new Date()): number {
  const start = new Date(fromIso)
  if (Number.isNaN(start.getTime())) return 0
  if (now.getTime() <= start.getTime()) return 0
  let months =
    (now.getFullYear() - start.getFullYear()) * 12 +
    (now.getMonth() - start.getMonth())
  if (now.getDate() < start.getDate()) months -= 1
  return Math.max(0, months)
}

function parseLoanTermMonths(remarks: string): number {
  const match = remarks.match(/\b(15|20|30)[\s-]*(?:year|yr)\b/i)
  if (!match) return DEFAULT_TERM_MONTHS
  return Number(match[1]) * 12
}

function asString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return undefined
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const cleaned = value.replace(/[$,\s]/g, '')
    const n = Number(cleaned)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function listingTermsIncludeAssumable(raw: Record<string, unknown> | undefined): boolean {
  if (!raw) return false
  const terms = raw['ListingTerms']
  if (typeof terms === 'string') {
    return terms.toLowerCase().includes('assumable')
  }
  if (Array.isArray(terms)) {
    return terms.some(
      (t) => typeof t === 'string' && t.toLowerCase().includes('assumable'),
    )
  }
  return false
}

export class AssumableLoanDataService {
  constructor(private readonly repliersListings: RepliersListings) {}

  async getLoanDataForMls(
    mlsNumber: string,
    boardId: number,
  ): Promise<AssumableLoanResponse> {
    debug('[assumable] fetching listing %s boardId=%d', mlsNumber, boardId)

    let listing: RplListingsSingle
    try {
      // Repliers omits `raw` unless requested. Ask for ListingTerms + remarks
      // only — PrivateRemarks stay in-process and are never returned.
      listing = await this.repliersListings.single({
        mlsNumber,
        boardId,
        fields: [
          'mlsNumber',
          'boardId',
          'listPrice',
          'address',
          'type',
          // Public description often carries rate/balance copy agents paste in.
          'details.description',
          'raw.ListingTerms',
          'raw.PrivateRemarks',
          'raw.PublicRemarks',
        ].join(','),
      })
    } catch (err) {
      debug('[assumable] listing fetch failed %s %O', mlsNumber, err)
      throw err
    }

    const raw = (listing as { raw?: Record<string, unknown> }).raw
    const isAssumable = listingTermsIncludeAssumable(raw)
    // Always return loanData so the PDP can offer manual calculation even when
    // ListingTerms does not include Assumable (plan: 100% manual coverage).
    const loanData = await this.getLoanData(listing)
    const listPrice = asNumber(listing.listPrice) ?? 0
    const address = (listing.address || {}) as AddressLike

    return {
      isAssumable,
      ...(isAssumable
        ? {}
        : { message: 'This property does not have an assumable loan' }),
      loanData,
      listing: {
        mlsNumber: listing.mlsNumber,
        listPrice,
        boardId: listing.boardId,
        address: {
          streetNumber: asString(address.streetNumber),
          streetName: asString(address.streetName),
          streetSuffix: asString(address.streetSuffix),
          city: asString(address.city),
          state: asString(address.state),
          zip: asString(address.zip),
        },
      },
    }
  }

  async getLoanData(listing: RplListingsSingle): Promise<LoanData> {
    const address = (listing.address || {}) as AddressLike
    const history = await this.getPurchaseHistory({
      streetNumber: asString(address.streetNumber),
      streetName: asString(address.streetName),
      city: asString(address.city),
      zip: asString(address.zip),
      unitNumber: asString(address.unitNumber),
      streetSuffix: asString(address.streetSuffix),
      mlsNumber: listing.mlsNumber,
      boardId: listing.boardId,
    })

    const subjectListPrice = asNumber(listing.listPrice)
    const lastSale =
      history.find((h) => isPurchaseSale(h, { listPrice: subjectListPrice })) ?? null

    const raw = (listing as { raw?: Record<string, unknown> }).raw || {}
    const privateRemarks = asString(raw['PrivateRemarks']) || ''
    const publicRemarks = asString(raw['PublicRemarks']) || ''
    const description =
      asString((listing.details as { description?: unknown } | undefined)?.description) || ''
    // Private remarks first, then public remarks, then listing description.
    const remarksData = this.parseLoanFromRemarks(
      privateRemarks,
      `${publicRemarks}\n${description}`,
    )

    const monthsElapsed = lastSale?.soldDate
      ? this.calculateMonthsElapsed(lastSale.soldDate)
      : null

    const termMonths = remarksData.originalTermMonths

    const originalLoanAmount = this.calculateOriginalLoan({
      currentBalance: remarksData.currentBalance,
      interestRate: remarksData.interestRate,
      monthsElapsed,
      totalMonths: termMonths,
    })

    const hasFullData = Boolean(remarksData.interestRate && remarksData.currentBalance)
    const hasPartialData = Boolean(
      remarksData.interestRate || remarksData.currentBalance || remarksData.loanType,
    )

    const detectionStatus: DetectionStatus = hasFullData
      ? 'full'
      : hasPartialData
        ? 'partial'
        : 'manual'

    const dataSource: LoanDataSource = hasFullData
      ? 'remarks'
      : hasPartialData
        ? 'estimated'
        : 'user-input'

    const dataSources: LoanData['dataSources'] = []
    if (remarksData.interestRate || remarksData.currentBalance || remarksData.loanType) {
      dataSources.push('listing_remarks')
    }
    if (lastSale) dataSources.push('purchase_history')
    if (!dataSources.length) dataSources.push('defaults')

    const warnings: string[] = []
    if (monthsElapsed != null && monthsElapsed > 240) {
      warnings.push(
        'Purchase is over 20 years ago — loan may have been refinanced. Verify with the listing agent.',
      )
    }
    if (monthsElapsed != null && monthsElapsed < 6) {
      warnings.push(
        'Recent purchase — assumption rules may differ (e.g. seller financing). Verify with the listing agent.',
      )
    }
    if (remarksData.balanceIsApproximate && remarksData.currentBalance != null) {
      warnings.push(
        'Loan balance was approximate in the listing — verify the current balance with the listing agent.',
      )
    }
    if (
      remarksData.currentBalance != null &&
      remarksData.interestRate != null &&
      monthsElapsed == null
    ) {
      warnings.push(
        'No purchase history — remaining loan term is unknown. Monthly payment assumes the full original term; verify with the listing agent.',
      )
    }

    const downPaymentPercent =
      remarksData.downPaymentPercent ?? this.getDefaultDownPayment(remarksData.loanType)

    const monthsRemaining =
      monthsElapsed != null ? Math.max(0, termMonths - monthsElapsed) : null

    return {
      detectionStatus,
      confidence: remarksData.confidence,
      purchaseDate: lastSale?.soldDate ?? null,
      purchasePrice: lastSale?.soldPrice ?? null,
      loanType: remarksData.loanType,
      interestRate: remarksData.interestRate,
      currentBalance: remarksData.currentBalance,
      originalLoanAmount,
      downPaymentPercent,
      monthsElapsed,
      monthsRemaining,
      originalTermMonths: termMonths,
      balanceIsApproximate: remarksData.balanceIsApproximate,
      dataSource,
      dataSources,
      warnings,
    }
  }

  async getPurchaseHistory(params: {
    streetNumber?: string
    streetName?: string
    city?: string
    zip?: string
    unitNumber?: string
    streetSuffix?: string
    mlsNumber?: string
    boardId?: number
  }): Promise<SaleHistory[]> {
    const hasAddress = Boolean(params.streetNumber && params.streetName)
    if (!hasAddress && !params.mlsNumber) {
      return []
    }

    try {
      const historyParams: Record<string, string | number> = {}
      if (hasAddress) {
        historyParams.streetNumber = params.streetNumber!
        historyParams.streetName = params.streetName!
        if (params.city) historyParams.city = params.city
        if (params.zip) historyParams.zip = params.zip
        if (params.unitNumber) historyParams.unitNumber = params.unitNumber
        if (params.streetSuffix) historyParams.streetSuffix = params.streetSuffix
      }
      if (params.mlsNumber) historyParams.mlsNumber = params.mlsNumber
      if (params.boardId != null) historyParams.boardId = params.boardId

      const result = await this.repliersListings.history(historyParams as any)
      const rows = Array.isArray(result?.history) ? result.history : []

      return rows
        .map((row) => ({
          soldDate: asString(row.soldDate) || null,
          soldPrice: asNumber(row.soldPrice),
          listPrice: asNumber(row.listPrice),
          lastStatus: asString(row.lastStatus) || null,
          type: asString((row as { type?: unknown }).type) || null,
        }))
        .filter((row) => row.soldDate || row.soldPrice != null)
    } catch (err) {
      debug('[assumable] history fetch failed %s %O', params.mlsNumber, err)
      return []
    }
  }

  parseLoanFromRemarks(privateRemarks: string, publicRemarks: string): ParsedLoanInfo {
    // Private first, then public/description — private tends to carry balance/rate details.
    const remarks = `${privateRemarks} ${publicRemarks}`.toLowerCase()

    let loanType: LoanType | null = null
    if (
      /\bva\s+(loan|mortgage|assumable)\b/.test(remarks) ||
      /\bassumable\s+va\b/.test(remarks) ||
      remarks.includes('va loan') ||
      remarks.includes('va mortgage')
    ) {
      loanType = 'VA'
    } else if (
      remarks.includes('fha loan') ||
      remarks.includes('fha mortgage') ||
      /\bfha\b/.test(remarks)
    ) {
      loanType = 'FHA'
    } else if (remarks.includes('conventional')) {
      loanType = 'Conventional'
    }

    const originalTermMonths = parseLoanTermMonths(remarks)

    // Prefer rates near loan/assumable/interest language; ignore cap-rate mentions.
    const scrubbed = remarks.replace(/cap\s*rate[^\d%]{0,40}\d+\.?\d*\s*%/gi, ' ')
    let interestRate: number | null = null
    const loanRateMatch = scrubbed.match(
      /(?:assumable|interest(?:\s+rate)?|(?<!cap\s)rate|loan|mortgage)[^\d%]{0,40}(\d+\.?\d*)\s*%/i,
    )
    const rateMatches = scrubbed.match(/(\d+\.?\d*)\s*%/g)
    const rateCandidate = loanRateMatch?.[1] || (rateMatches?.[0] || '').replace('%', '')
    if (rateCandidate) {
      const parsed = parseFloat(rateCandidate)
      const hasLoanContext = Boolean(loanRateMatch)
      if (
        Number.isFinite(parsed) &&
        parsed > 0 &&
        parsed < 20 &&
        (hasLoanContext || parsed < 7)
      ) {
        interestRate = parsed
      }
    }

    const { amount: currentBalance, isApproximate: balanceIsApproximate } =
      this.parseBalanceAmount(remarks)

    const confidence: Confidence =
      loanType && interestRate && currentBalance && !balanceIsApproximate
        ? 'high'
        : interestRate || currentBalance
          ? 'medium'
          : 'low'

    return {
      loanType,
      interestRate,
      currentBalance,
      balanceIsApproximate,
      originalTermMonths,
      confidence,
      downPaymentPercent: loanType ? this.getDefaultDownPayment(loanType) : null,
    }
  }

  /** Parse loan balance from free text, including `$443k` / `443,000` forms. */
  parseBalanceAmount(remarks: string): { amount: number | null; isApproximate: boolean } {
    const patterns: Array<{ pattern: RegExp; approximate: boolean }> = [
      { pattern: /balance[^\d$]{0,40}\$?([\d,]+)\s*(k)\b/i, approximate: false },
      { pattern: /balance[:\s]+\$?([\d,]+(?:\.\d+)?)\s*(k)?\b/i, approximate: false },
      { pattern: /\$?([\d,]+)\s*(k)?\s+balance/i, approximate: false },
      { pattern: /loan\s+amount[:\s]+\$?([\d,]+(?:\.\d+)?)\s*(k)?\b/i, approximate: false },
      {
        pattern: /remaining\s+(?:loan\s+)?(?:balance|principal)[:\s]+\$?([\d,]+(?:\.\d+)?)\s*(k)?\b/i,
        approximate: false,
      },
      { pattern: /approx\.?\s*\$?([\d,]+(?:\.\d+)?)\s*(k)\b/i, approximate: true },
    ]

    for (const { pattern, approximate } of patterns) {
      const match = remarks.match(pattern)
      if (!match?.[1]) continue
      let n = parseFloat(match[1].replace(/,/g, ''))
      if (!Number.isFinite(n)) continue
      if ((match[2] || '').toLowerCase() === 'k') n *= 1000
      if (n > 1000) {
        const matchApproximate =
          approximate || /\bapprox\.?\b/i.test(match[0] ?? '')
        return { amount: Math.round(n), isApproximate: matchApproximate }
      }
    }
    return { amount: null, isApproximate: false }
  }

  calculateOriginalLoan(params: ReverseCalcParams): number | null {
    const { currentBalance, interestRate, monthsElapsed, totalMonths = DEFAULT_TERM_MONTHS } =
      params

    if (
      currentBalance == null ||
      interestRate == null ||
      monthsElapsed == null ||
      currentBalance <= 0 ||
      interestRate <= 0 ||
      monthsElapsed <= 0 ||
      monthsElapsed >= totalMonths
    ) {
      return null
    }

    const monthlyRate = interestRate / 100 / 12
    const factor1 = Math.pow(1 + monthlyRate, totalMonths)
    const factor2 = Math.pow(1 + monthlyRate, monthsElapsed)
    const denom = factor1 - factor2
    if (denom <= 0) return null

    const original = currentBalance * (factor1 - 1) / denom
    return Number.isFinite(original) ? Math.round(original) : null
  }

  getDefaultDownPayment(loanType: LoanType | null): number {
    switch (loanType) {
      case 'VA':
        return 0
      case 'FHA':
        return 3.5
      case 'Conventional':
        return 20
      default:
        return 20
    }
  }

  calculateMonthsElapsed(soldDate: string, now: Date = new Date()): number {
    return calendarMonthsBetween(soldDate, now)
  }

  /** Remaining balance given original principal and months paid. */
  calculateRemainingBalance(
    originalLoan: number,
    interestRate: number,
    totalMonths: number,
    monthsPaid: number,
  ): number | null {
    if (originalLoan <= 0 || interestRate < 0 || monthsPaid < 0 || monthsPaid >= totalMonths) {
      return null
    }
    if (interestRate === 0) {
      return originalLoan * (1 - monthsPaid / totalMonths)
    }
    const monthlyRate = interestRate / 100 / 12
    const factor1 = Math.pow(1 + monthlyRate, totalMonths)
    const factor2 = Math.pow(1 + monthlyRate, monthsPaid)
    const balance = originalLoan * (factor1 - factor2) / (factor1 - 1)
    return Number.isFinite(balance) ? Math.round(balance) : null
  }
}

export { listingTermsIncludeAssumable }
