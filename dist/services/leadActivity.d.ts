import { type SureSendActivityProperty, type SureSendActivityTaskType } from './suresend.js';
/**
 * Lead-activity tracking (Ruuster parity).
 *
 * One activity = one SureSend timeline event, plus optional tags / note /
 * task on the same person. Every activity carries the Ruuster webhook name
 * in `metadata.ruusterEvent` (e.g. 'lead.login', 'lead.favorite') so the
 * data lines up if Ruuster is ever connected, and — when a listing is
 * involved — MLS number, address, price and listing URL so agents see the
 * home directly in the SureSend timeline.
 *
 * Failures must never break the user-facing request: callers use
 * `trackLeadActivitySafe`, which pushes failed activities onto the shared
 * `failed_leads` retry queue (drained by the frontend lead-queue cron).
 */
export type LeadActivityProperty = SureSendActivityProperty & {
    /** Canonical (or /listing/<mls>) URL — agents click through from the CRM. */
    url?: string;
};
export type LeadActivity = {
    /** Lead email — the durable identifier across site_users and SureSend. */
    email: string;
    /**
     * SureSend event type. Custom types are accepted verbatim (verified).
     * Optional: tag/note-only activities (e.g. repeat-view alerts) skip the
     * event to avoid double-counting events the pixel already sends.
     */
    eventType?: string;
    /** Ruuster webhook name, e.g. 'lead.login'. Stored in event metadata. */
    ruusterEvent: string;
    tags?: string[];
    /** Tags to REMOVE (30-day rule-tag expiry sweep). */
    removeTags?: string[];
    note?: {
        subject: string;
        body: string;
    };
    task?: {
        name: string;
        type: SureSendActivityTaskType;
        dueDateTime?: string;
    };
    property?: LeadActivityProperty;
    metadata?: Record<string, string | number | boolean>;
};
/** Absolute listing URL for CRM links. /listing/<mls> resolves by MLS number. */
export declare function listingUrl(mlsNumber?: string): string | undefined;
/**
 * Fire one lead activity. Throws on SureSend failure — callers that cannot
 * throw should use `trackLeadActivitySafe` instead.
 */
export declare function trackLeadActivity(activity: LeadActivity): Promise<{
    personId: string | null;
}>;
/**
 * Non-throwing variant for fire-and-forget call sites (auth, favorites,
 * search history, ...). On failure the activity is queued for retry and a
 * warn is logged — the HTTP request that triggered it always succeeds.
 */
export declare function trackLeadActivitySafe(activity: LeadActivity): Promise<void>;
//# sourceMappingURL=leadActivity.d.ts.map