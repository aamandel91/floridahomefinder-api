/**
 * Home-value valuation email (initial + biweekly updates) with sold comps.
 * Dollar estimate is omitted from the body — CTA links to the full report.
 */
export interface HomeValueEmailComp {
    address: string;
    soldPrice: number;
    beds?: number;
    baths?: number;
    sqft?: number;
    soldDate?: string;
    distanceMi?: number;
    photoUrl?: string;
}
export interface HomeValueEmailPayload {
    toEmail: string;
    toName?: string;
    propertyAddress: string;
    value: number;
    low: number;
    high: number;
    previousValue?: number | null;
    comparables: HomeValueEmailComp[];
    unsubscribeUrl: string;
    /** Link behind the primary CTA (CMA / market report). Falls back to /home-value. */
    viewUrl?: string;
    /** When true, subject is prefixed with [TEST] and no subscription is implied. */
    isTest?: boolean;
    isUpdate?: boolean;
}
export declare function buildHomeValueEmailHtml(payload: HomeValueEmailPayload): {
    subject: string;
    html: string;
    text: string;
};
export declare function sendHomeValueEmail(payload: HomeValueEmailPayload): Promise<{
    messageId: string | null;
    skipped?: string;
}>;
//# sourceMappingURL=homeValueEmail.d.ts.map