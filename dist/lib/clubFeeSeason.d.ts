/** Calendar year that starts the membership fee season (from feesVerifiedOn). */
export declare function feeSeasonStartYear(feesVerifiedOn?: string | null, now?: Date): number;
export declare function clubFeeSeasonLabel(feesVerifiedOn?: string | null, now?: Date): string;
export declare function syncClubMetaTitleFeeSeason(metaTitle: string | undefined | null, club: {
    feesVerifiedOn?: string | null;
    duesRange?: string | null;
    feeRows?: Array<{
        amount?: string;
        fee?: string;
    }> | null;
}, hasFees: boolean): string | undefined;
//# sourceMappingURL=clubFeeSeason.d.ts.map