/**
 * Persist and load read-only Market Report / Comparison snapshots.
 */
import { tenant as backendTenant } from '../config/tenant.config.js';
import { MARKET_REPORT_TTL_DAYS, MarketReportModel, } from '../models/MarketReport.js';
import { runMarketReport, runMarketComparison, } from './marketReport.js';
// ─── URL helpers ──────────────────────────────────────────────────────────────
function reportUrl(token, kind) {
    const site = backendTenant.brand.siteUrl.replace(/\/$/, '');
    return kind === 'comparison'
        ? `${site}/market-comparison/${token}`
        : `${site}/market-report/${token}`;
}
function expiresAt() {
    const d = new Date();
    d.setDate(d.getDate() + MARKET_REPORT_TTL_DAYS);
    return d;
}
export async function createMarketReport(input) {
    const result = input.result ?? (await runMarketReport(input.filters));
    const exp = expiresAt();
    const doc = await MarketReportModel.create({
        kind: 'report',
        filters: input.filters,
        result: result,
        createdBy: input.createdBy,
        expiresAt: exp,
    });
    return {
        token: doc.token,
        url: reportUrl(doc.token, 'report'),
        kind: 'report',
        filters: doc.filters,
        result,
        createdBy: doc.createdBy,
        expiresAt: exp.toISOString(),
        createdAt: doc.createdAt.toISOString(),
    };
}
export async function getMarketReportByToken(token) {
    if (!token)
        return null;
    const doc = await MarketReportModel.findOne({ token, kind: 'report' }).lean();
    if (!doc)
        return null;
    if (doc.expiresAt && new Date(doc.expiresAt) < new Date())
        return null;
    return {
        token: doc.token,
        url: reportUrl(doc.token, 'report'),
        kind: 'report',
        filters: doc.filters,
        result: doc.result,
        createdBy: doc.createdBy,
        expiresAt: new Date(doc.expiresAt).toISOString(),
        createdAt: new Date(doc.createdAt).toISOString(),
    };
}
export async function createMarketComparison(input) {
    const result = input.result ?? (await runMarketComparison(input.filtersA, input.filtersB));
    const exp = expiresAt();
    const doc = await MarketReportModel.create({
        kind: 'comparison',
        filtersA: input.filtersA,
        filtersB: input.filtersB,
        result: result,
        createdBy: input.createdBy,
        expiresAt: exp,
    });
    return {
        token: doc.token,
        url: reportUrl(doc.token, 'comparison'),
        kind: 'comparison',
        filtersA: doc.filtersA,
        filtersB: doc.filtersB,
        result,
        createdBy: doc.createdBy,
        expiresAt: exp.toISOString(),
        createdAt: doc.createdAt.toISOString(),
    };
}
export async function getMarketComparisonByToken(token) {
    if (!token)
        return null;
    const doc = await MarketReportModel.findOne({ token, kind: 'comparison' }).lean();
    if (!doc)
        return null;
    if (doc.expiresAt && new Date(doc.expiresAt) < new Date())
        return null;
    return {
        token: doc.token,
        url: reportUrl(doc.token, 'comparison'),
        kind: 'comparison',
        filtersA: doc.filtersA,
        filtersB: doc.filtersB,
        result: doc.result,
        createdBy: doc.createdBy,
        expiresAt: new Date(doc.expiresAt).toISOString(),
        createdAt: new Date(doc.createdAt).toISOString(),
    };
}
//# sourceMappingURL=marketReportPersistence.js.map