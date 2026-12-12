/**
 * Admin / MCP Repliers PublicRecord helpers.
 * Owner names only when includeOwner=true (never for public site responses).
 */
export type PublicRecordLocation = {
    locationId: string;
    name: string;
    address?: Record<string, unknown> | null;
    map?: {
        latitude?: unknown;
        longitude?: unknown;
    } | null;
    publicRecord?: Record<string, unknown> | null;
};
export declare function lookupPublicRecordByPoint(lat: number, long: number, opts?: {
    includeOwner?: boolean;
}): Promise<PublicRecordLocation[]>;
export declare function countParcelsInMapPolygon(mapJson: string): Promise<{
    parcelCount: number;
    pagesCapped: boolean;
}>;
export declare function extractBuildingFacts(loc: PublicRecordLocation | null | undefined): {
    sqft: number | null;
    yearBuilt: number | null;
    ownerFullName: string | null;
};
/** MLS vs assessor mismatch — same bands as CMA similarity scoring. */
export declare function publicRecordSanityFlags(input: {
    mlsSqft?: number | null;
    mlsYearBuilt?: number | null;
    recordSqft?: number | null;
    recordYearBuilt?: number | null;
}): {
    sqftMismatch: boolean;
    yearMismatch: boolean;
    flags: string[];
};
//# sourceMappingURL=publicRecord.d.ts.map