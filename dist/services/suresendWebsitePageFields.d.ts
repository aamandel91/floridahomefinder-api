/** SureSend people field (GET /api/partner/customFields). */
export declare const LANDING_PAGE_FIELD = "landing_page";
export declare const WEBSITE_REGISTRATION_PAGE_FIELD = "website_registration_page";
export declare const LANDING_REFERRER_FIELD = "landing_referrer";
/** First-touch attribution — never overwrite once set on the person. */
export declare const FIRST_TOUCH_UTM_FIELDS: readonly ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
export declare const FIRST_TOUCH_CLICK_ID_FIELDS: readonly ["gclid", "gbraid", "wbraid"];
/** @deprecated Use {@link LANDING_PAGE_FIELD}. Queued leads may still carry the old key. */
export declare const WEBSITE_LANDING_PAGE_FIELD = "website_landing_page";
/** Sources that may set {@link WEBSITE_REGISTRATION_PAGE_FIELD} on the person. */
export declare const REGISTRATION_PAGE_SOURCES: Set<string>;
export declare function isEmptySureSendCustomValue(value: unknown): boolean;
export type WebsitePageFieldMergeResult = {
    customFields: Record<string, string | number | boolean>;
    /** Submit-time page URL when the registration field was not updated (for events). */
    formSubmitPage?: string;
};
/**
 * Preserve first-touch landing and registration URLs on existing contacts.
 */
export declare function applyWebsitePageFieldPolicy(fields: Record<string, string | number | boolean>, options: {
    existing?: Record<string, unknown>;
    source?: string;
}): WebsitePageFieldMergeResult;
//# sourceMappingURL=suresendWebsitePageFields.d.ts.map