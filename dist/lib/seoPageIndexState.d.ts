export interface SeoPageIndexState {
    indexable: boolean;
    /** ISO date — while set and in the future, page stays indexable despite low count. */
    graceUntil: string | null;
    activeCount: number;
    lastmod: string;
}
export interface SeoPagePreviousDoc {
    indexable?: boolean;
    graceUntil?: string | null;
    activeCount?: number;
}
/** D2 + 30-day grace after count dips below threshold. */
export declare function computeSeoPageIndexState(activeCount: number, previous?: SeoPagePreviousDoc | null, now?: Date): SeoPageIndexState;
//# sourceMappingURL=seoPageIndexState.d.ts.map