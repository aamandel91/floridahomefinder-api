export interface ClubMarketClub {
    slug: string;
    boundary?: unknown;
    excludeBoundary?: unknown;
    repliersFilters?: {
        map?: unknown;
        neighborhood?: string[] | null;
        city?: string[] | null;
        area?: string[] | null;
        zip?: string[] | null;
    } | null;
}
export interface ClubMarketTimelineMonth {
    month: string;
    newListings: number | null;
    soldCount: number | null;
    medianSoldPrice: number | null;
    avgDom: number | null;
    soldPriceSqft: number | null;
}
export interface ClubMarketComputation {
    activeCount: number;
    medianListPrice: number | null;
    avgListPsf: number | null;
    sold12: number;
    soldPrior12: number;
    medianSold: number | null;
    medianSoldPrior: number | null;
    avgDom: number | null;
    avgDomPrior: number | null;
    avgSoldPsf: number | null;
    avgSoldPsfPrior: number | null;
    dollarVolume: number | null;
    dollarVolumePrior: number | null;
    saleToList: number | null;
    aboveAskingPct: number | null;
    belowAskingPct: number | null;
    newListings: number;
    newListingsPrior: number;
    soldPerMonth: number | null;
    soldPerMonthPrior: number | null;
    moi: number | null;
    moiPrior: number | null;
    absorption: number | null;
    absorptionPrior: number | null;
    priceTrend: number | null;
    priceTrendPrior: number | null;
    timeline: ClubMarketTimelineMonth[];
}
type Row = Record<string, unknown>;
export declare function loadClubMarketInventory(club: ClubMarketClub): Promise<{
    active: Row[];
    sold: Row[];
}>;
export declare function computeClubMarket(input: {
    active: Row[];
    sold: Row[];
    now?: Date;
}): ClubMarketComputation;
/**
 * Days from the original listing entry (fallback: list date) to the closing
 * date (fallback: sold date). Repliers `daysOnMarket` is days since the last
 * status change, which is a handful of days on a lot of closed clubs.
 */
export declare function cumulativeDom(row: Row): number | null;
export {};
//# sourceMappingURL=clubMarketFromListings.d.ts.map