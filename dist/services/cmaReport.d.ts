/**
 * Persist and load read-only CMA report snapshots for shareable client links.
 */
import { type ICmaReportAddress, type ICmaReportDetails } from '../models/CmaReport.js';
import { type CmaResult, type CmaSearchOptions } from './cma.js';
export interface CreateCmaReportInput {
    address: ICmaReportAddress;
    details: ICmaReportDetails;
    lat?: number;
    long?: number;
    options?: CmaSearchOptions;
    createdBy?: string;
    /** Precomputed CMA (avoids a second Repliers round-trip). */
    estimate?: CmaResult;
}
export interface CmaReportPublic {
    token: string;
    url: string;
    address: ICmaReportAddress;
    details: ICmaReportDetails;
    lat?: number;
    long?: number;
    estimate: number;
    estimateLow: number;
    estimateHigh: number;
    confidence: number;
    comparablesUsed: number;
    pricePerSqft?: number;
    comparables: CmaResult['comparables'];
    search: CmaResult['search'];
    createdBy?: string;
    expiresAt: string;
    createdAt: string;
}
export declare function createCmaReport(input: CreateCmaReportInput): Promise<CmaReportPublic>;
export declare function getCmaReportByToken(token: string): Promise<CmaReportPublic | null>;
//# sourceMappingURL=cmaReport.d.ts.map