import type { LeadActivity } from './leadActivity.js';
/**
 * Backend bridge into the shared failed-lead retry queue.
 *
 * The frontend owns the queue (`failed_leads` collection, drained by the
 * /api/cron/lead-queue-retry worker) and both apps share the same Mongo
 * database, so the backend can enqueue directly with the exact document
 * shape the frontend worker expects. Activity items carry
 * `queueSource: 'lead_activity'` and a full `payload.activity` spec; the
 * retry worker replays them through POST /api/suresend/activity.
 */
export declare const LEAD_ACTIVITY_QUEUE_SOURCE = "lead_activity";
/** Persist a failed lead activity. Never throws — queueing must not break the request. */
export declare function enqueueFailedActivity(activity: LeadActivity, error: unknown): Promise<void>;
//# sourceMappingURL=leadActivityQueue.d.ts.map