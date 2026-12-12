/**
 * Persist and load read-only CMA report snapshots for shareable client links.
 */

import { tenant as backendTenant } from '../config/tenant.config.js'
import {
  CMA_REPORT_TTL_DAYS,
  CmaReportModel,
  type ICmaReport,
  type ICmaReportAddress,
  type ICmaReportDetails,
} from '../models/CmaReport.js'
import {
  runCma,
  type CmaInput,
  type CmaResult,
  type CmaSearchOptions,
} from './cma.js'

export interface CreateCmaReportInput {
  address: ICmaReportAddress
  details: ICmaReportDetails
  lat?: number
  long?: number
  options?: CmaSearchOptions
  createdBy?: string
  /** Precomputed CMA (avoids a second Repliers round-trip). */
  estimate?: CmaResult
}

export interface CmaReportPublic {
  token: string
  url: string
  address: ICmaReportAddress
  details: ICmaReportDetails
  lat?: number
  long?: number
  estimate: number
  estimateLow: number
  estimateHigh: number
  confidence: number
  comparablesUsed: number
  pricePerSqft?: number
  comparables: CmaResult['comparables']
  search: CmaResult['search']
  createdBy?: string
  expiresAt: string
  createdAt: string
}

function reportUrl(token: string): string {
  const siteUrl = backendTenant.brand.siteUrl.replace(/\/$/, '')
  return `${siteUrl}/cma/${token}`
}

function propertyAddressLine(address: ICmaReportAddress): string {
  if (address.fullText?.trim()) return address.fullText.trim()
  return [
    [address.streetNumber, address.streetName, address.streetSuffix]
      .filter(Boolean)
      .join(' '),
    address.unitNumber ? `#${address.unitNumber}` : '',
    address.city,
    address.state || 'FL',
    address.zip,
  ]
    .filter(Boolean)
    .join(', ')
}

function toPublic(doc: ICmaReport): CmaReportPublic {
  return {
    token: doc.token,
    url: reportUrl(doc.token),
    address: doc.address,
    details: doc.details,
    lat: doc.lat,
    long: doc.long,
    estimate: doc.value,
    estimateLow: doc.low,
    estimateHigh: doc.high,
    confidence: doc.confidence,
    comparablesUsed: doc.comparablesUsed,
    pricePerSqft: doc.pricePerSqft,
    comparables: doc.comparables ?? [],
    search: doc.search,
    createdBy: doc.createdBy,
    expiresAt: doc.expiresAt.toISOString(),
    createdAt: doc.createdAt.toISOString(),
  }
}

export async function createCmaReport(
  input: CreateCmaReportInput,
): Promise<CmaReportPublic> {
  const cmaInput: CmaInput = {
    address: input.address,
    details: input.details,
    lat: input.lat,
    long: input.long,
    options: input.options,
  }

  const estimate = input.estimate ?? (await runCma(cmaInput))
  const expiresAt = new Date()
  expiresAt.setDate(expiresAt.getDate() + CMA_REPORT_TTL_DAYS)

  // Ensure fullText is set for the report page header
  const address: ICmaReportAddress = {
    ...input.address,
    fullText: input.address.fullText || propertyAddressLine(input.address),
  }

  const doc = await CmaReportModel.create({
    address,
    details: input.details,
    lat: estimate.lat ?? input.lat,
    long: estimate.long ?? input.long,
    value: estimate.value,
    low: estimate.low,
    high: estimate.high,
    confidence: estimate.confidence,
    comparablesUsed: estimate.comparablesUsed,
    pricePerSqft: estimate.pricePerSqft,
    comparables: estimate.comparables,
    search: estimate.search,
    createdBy: input.createdBy,
    expiresAt,
  })

  return toPublic(doc)
}

export async function getCmaReportByToken(
  token: string,
): Promise<CmaReportPublic | null> {
  if (!token) return null
  const doc = await CmaReportModel.findOne({ token }).lean<ICmaReport | null>()
  if (!doc) return null
  if (doc.expiresAt && new Date(doc.expiresAt) < new Date()) return null
  // lean docs lack Document methods — synthesize public shape
  return {
    token: doc.token,
    url: reportUrl(doc.token),
    address: doc.address,
    details: doc.details,
    lat: doc.lat,
    long: doc.long,
    estimate: doc.value,
    estimateLow: doc.low,
    estimateHigh: doc.high,
    confidence: doc.confidence,
    comparablesUsed: doc.comparablesUsed,
    pricePerSqft: doc.pricePerSqft,
    comparables: doc.comparables ?? [],
    search: doc.search,
    createdBy: doc.createdBy,
    expiresAt: new Date(doc.expiresAt).toISOString(),
    createdAt: new Date(doc.createdAt).toISOString(),
  }
}
