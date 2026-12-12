/**
 * Persist and load read-only Market Report / Comparison snapshots.
 */

import { tenant as backendTenant } from '../config/tenant.config.js'
import {
  MARKET_REPORT_TTL_DAYS,
  MarketReportModel,
  type IMarketReport,
  type IMarketFilters,
} from '../models/MarketReport.js'
import {
  runMarketReport,
  runMarketComparison,
  type MarketReportFilters,
  type MarketReportResult,
  type MarketComparisonResult,
} from './marketReport.js'

// ─── URL helpers ──────────────────────────────────────────────────────────────

function reportUrl(token: string, kind: 'report' | 'comparison'): string {
  const site = backendTenant.brand.siteUrl.replace(/\/$/, '')
  return kind === 'comparison'
    ? `${site}/market-comparison/${token}`
    : `${site}/market-report/${token}`
}

function expiresAt(): Date {
  const d = new Date()
  d.setDate(d.getDate() + MARKET_REPORT_TTL_DAYS)
  return d
}

// ─── Single report ────────────────────────────────────────────────────────────

export interface CreateMarketReportInput {
  filters: MarketReportFilters
  createdBy?: string
  /** Pre-computed result (avoids a double Repliers round-trip). */
  result?: MarketReportResult
}

export interface MarketReportPublic {
  token: string
  url: string
  kind: 'report'
  filters: IMarketFilters
  result: MarketReportResult
  createdBy?: string
  expiresAt: string
  createdAt: string
}

export async function createMarketReport(
  input: CreateMarketReportInput,
): Promise<MarketReportPublic> {
  const result = input.result ?? (await runMarketReport(input.filters))
  const exp = expiresAt()

  const doc = await MarketReportModel.create({
    kind: 'report',
    filters: input.filters as IMarketFilters,
    result: result as unknown as Record<string, unknown>,
    createdBy: input.createdBy,
    expiresAt: exp,
  })

  return {
    token: doc.token,
    url: reportUrl(doc.token, 'report'),
    kind: 'report',
    filters: doc.filters as IMarketFilters,
    result,
    createdBy: doc.createdBy,
    expiresAt: exp.toISOString(),
    createdAt: doc.createdAt.toISOString(),
  }
}

export async function getMarketReportByToken(
  token: string,
): Promise<MarketReportPublic | null> {
  if (!token) return null
  const doc = await MarketReportModel.findOne({ token, kind: 'report' }).lean<IMarketReport | null>()
  if (!doc) return null
  if (doc.expiresAt && new Date(doc.expiresAt) < new Date()) return null

  return {
    token: doc.token,
    url: reportUrl(doc.token, 'report'),
    kind: 'report',
    filters: doc.filters as IMarketFilters,
    result: doc.result as unknown as MarketReportResult,
    createdBy: doc.createdBy,
    expiresAt: new Date(doc.expiresAt).toISOString(),
    createdAt: new Date(doc.createdAt).toISOString(),
  }
}

// ─── Comparison ───────────────────────────────────────────────────────────────

export interface CreateMarketComparisonInput {
  filtersA: MarketReportFilters
  filtersB: MarketReportFilters
  createdBy?: string
  result?: MarketComparisonResult
}

export interface MarketComparisonPublic {
  token: string
  url: string
  kind: 'comparison'
  filtersA: IMarketFilters
  filtersB: IMarketFilters
  result: MarketComparisonResult
  createdBy?: string
  expiresAt: string
  createdAt: string
}

export async function createMarketComparison(
  input: CreateMarketComparisonInput,
): Promise<MarketComparisonPublic> {
  const result = input.result ?? (await runMarketComparison(input.filtersA, input.filtersB))
  const exp = expiresAt()

  const doc = await MarketReportModel.create({
    kind: 'comparison',
    filtersA: input.filtersA as IMarketFilters,
    filtersB: input.filtersB as IMarketFilters,
    result: result as unknown as Record<string, unknown>,
    createdBy: input.createdBy,
    expiresAt: exp,
  })

  return {
    token: doc.token,
    url: reportUrl(doc.token, 'comparison'),
    kind: 'comparison',
    filtersA: doc.filtersA as IMarketFilters,
    filtersB: doc.filtersB as IMarketFilters,
    result,
    createdBy: doc.createdBy,
    expiresAt: exp.toISOString(),
    createdAt: doc.createdAt.toISOString(),
  }
}

export async function getMarketComparisonByToken(
  token: string,
): Promise<MarketComparisonPublic | null> {
  if (!token) return null
  const doc = await MarketReportModel.findOne({ token, kind: 'comparison' }).lean<IMarketReport | null>()
  if (!doc) return null
  if (doc.expiresAt && new Date(doc.expiresAt) < new Date()) return null

  return {
    token: doc.token,
    url: reportUrl(doc.token, 'comparison'),
    kind: 'comparison',
    filtersA: doc.filtersA as IMarketFilters,
    filtersB: doc.filtersB as IMarketFilters,
    result: doc.result as unknown as MarketComparisonResult,
    createdBy: doc.createdBy,
    expiresAt: new Date(doc.expiresAt).toISOString(),
    createdAt: new Date(doc.createdAt).toISOString(),
  }
}
