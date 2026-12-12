import type { LeadActivity } from './leadActivity.js';
export type CriteriaChange = {
    field: string;
    label: string;
    from: string;
    to: string;
};
/** Ordered, human-readable diff between two criteria objects. */
export declare function diffCriteria(oldFilters: Record<string, unknown>, newFilters: Record<string, unknown>): CriteriaChange[];
export declare function buildSavedSearchUpdateActivity(input: {
    email: string;
    searchName: string;
    searchId: string;
    changes: CriteriaChange[];
    totalMatchCount?: number;
}): LeadActivity;
//# sourceMappingURL=savedSearchUpdate.d.ts.map