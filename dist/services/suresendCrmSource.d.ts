/** SureSend person source — must match an existing CRM source name. */
export declare const SURESEND_SOURCE_CHATGPT = "ChatGPT";
export type LeadSourceAttributionInput = {
    trafficType?: string;
    gclid?: string;
    gbraid?: string;
    wbraid?: string;
    utm?: {
        medium?: string;
    };
    customFields?: Record<string, string | number | boolean>;
};
/** PPC visit (Google Ads click IDs or paid UTM medium), aligned with frontend trafficSource. */
export declare function isLeadPpcTraffic(input: LeadSourceAttributionInput): boolean;
/** SureSend person `source` — e.g. floridacountryclubhomes.com - Google Ads. */
export declare function resolveSureSendPersonSource(input: LeadSourceAttributionInput): string;
export declare function isChatGptUtmSource(raw: string | undefined | null): boolean;
export declare function firstTouchUtmSourceFromLead(input: {
    utm?: {
        source?: string;
    };
    customFields?: Record<string, string | number | boolean>;
}): string | undefined;
/**
 * When true, keep the person's existing CRM source on update (e.g. Zillow)
 * and record the ChatGPT visit in the Website session note instead.
 */
export declare function preserveExistingCrmSourceForChatGptVisit(existingSource: string | undefined): boolean;
export declare const CHATGPT_VISIT_NOTE_LINE = "This visit is attributed to ChatGPT (first-touch UTM).";
//# sourceMappingURL=suresendCrmSource.d.ts.map