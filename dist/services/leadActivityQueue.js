import crypto from 'node:crypto';
import mongoose from 'mongoose';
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
export const LEAD_ACTIVITY_QUEUE_SOURCE = 'lead_activity';
const COLLECTION = 'failed_leads';
const errorToReason = (err) => {
    if (err instanceof Error)
        return err.message.slice(0, 500);
    return String(err).slice(0, 500);
};
/** Persist a failed lead activity. Never throws — queueing must not break the request. */
export async function enqueueFailedActivity(activity, error) {
    try {
        const db = mongoose.connection.db;
        if (!db) {
            throw new Error('Mongo connection not ready');
        }
        await db.collection(COLLECTION).insertOne({
            id: crypto.randomUUID(),
            payload: {
                email: activity.email.trim().toLowerCase(),
                // Gives the admin lead-queue UI a readable "form type" column.
                formType: `activity:${activity.ruusterEvent}`,
                activity,
            },
            queueSource: LEAD_ACTIVITY_QUEUE_SOURCE,
            reason: errorToReason(error),
            attempts: 1,
            createdAt: new Date().toISOString(),
            lastAttemptAt: new Date().toISOString(),
        });
    }
    catch (err) {
        // Last-resort logging: queueing itself failed.
        console.error('[LeadActivityQueue] CRITICAL: failed to persist activity', activity, err);
    }
}
//# sourceMappingURL=leadActivityQueue.js.map