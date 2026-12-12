import mongoose, { Document, Model } from 'mongoose';
/**
 * Per-lead applied-tag state (Zillow-parity rule tags).
 *
 * One document per (email, tag): makes "apply each tag once" enforceable,
 * carries the 30-day expiry for the rule-based tags, and remembers what a
 * retrigger should refresh instead of duplicating notes.
 *
 * Action tags (Requested Home Value, Viewing Rentals, ...) persist —
 * expiresAt stays null. Rule tags (Reengaged Buyer, Specific Home Interest,
 * Browsing New Area) expire 30 days after the last trigger; the daily sweep
 * (services/leadTags.ts → removeExpiredLeadTags) removes them from SureSend
 * and deletes the state doc. The Mongo TTL purges a week after expiry as a
 * safety net if the sweep is ever down.
 */
export interface ILeadTagState extends Document {
    email: string;
    userId?: mongoose.Types.ObjectId;
    tag: string;
    appliedAt: Date;
    /** null → persistent action tag; set → sweep removes after this instant. */
    expiresAt?: Date | null;
    lastTriggerAt: Date;
    /** Trigger context (zip, mlsNumber, view count) for refreshes/audits. */
    metadata?: Record<string, unknown>;
    createdAt: Date;
    updatedAt: Date;
}
export declare const LeadTagStateModel: Model<ILeadTagState>;
//# sourceMappingURL=LeadTagState.d.ts.map