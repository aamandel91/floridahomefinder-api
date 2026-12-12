/**
 * Persist and load read-only Market Report / Comparison snapshots.
 */
import { type IMarketFilters } from '../models/MarketReport.js';
import { type MarketReportFilters, type MarketReportResult, type MarketComparisonResult } from './marketReport.js';
export interface CreateMarketReportInput {
    filters: MarketReportFilters;
    createdBy?: string;
    /** Pre-computed result (avoids a double Repliers round-trip). */
    result?: MarketReportResult;
}
export interface MarketReportPublic {
    token: string;
    url: string;
    kind: 'report';
    filters: IMarketFilters;
    result: MarketReportResult;
    createdBy?: string;
    expiresAt: string;
    createdAt: string;
}
export declare function createMarketReport(input: CreateMarketReportInput): Promise<MarketReportPublic>;
export declare function getMarketReportByToken(token: string): Promise<MarketReportPublic | null>;
export interface CreateMarketComparisonInput {
    filtersA: MarketReportFilters;
    filtersB: MarketReportFilters;
    createdBy?: string;
    result?: MarketComparisonResult;
}
export interface MarketComparisonPublic {
    token: string;
    url: string;
    kind: 'comparison';
    filtersA: IMarketFilters;
    filtersB: IMarketFilters;
    result: MarketComparisonResult;
    createdBy?: string;
    expiresAt: string;
    createdAt: string;
}
export declare function createMarketComparison(input: CreateMarketComparisonInput): Promise<MarketComparisonPublic>;
export declare function getMarketComparisonByToken(token: string): Promise<MarketComparisonPublic | null>;
//# sourceMappingURL=marketReportPersistence.d.ts.map