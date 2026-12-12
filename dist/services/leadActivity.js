import { tenant } from '../config/tenant.config.js';
import { logger } from './instances.js';
import { enqueueFailedActivity } from './leadActivityQueue.js';
import { applyTagsToPerson, createEventRaw, createNoteForPerson, createTaskForPerson, findPersonIdByEmail, removeTagsFromPerson, } from './suresend.js';
/** Absolute listing URL for CRM links. /listing/<mls> resolves by MLS number. */
export function listingUrl(mlsNumber) {
    if (!mlsNumber)
        return undefined;
    const base = tenant.brand.siteUrl.replace(/\/$/, '');
    return `${base}/listing/${encodeURIComponent(mlsNumber)}`;
}
function stripUndefined(obj) {
    for (const key of Object.keys(obj)) {
        if (obj[key] === undefined)
            delete obj[key];
    }
    return obj;
}
/**
 * Fire one lead activity. Throws on SureSend failure — callers that cannot
 * throw should use `trackLeadActivitySafe` instead.
 */
export async function trackLeadActivity(activity) {
    const email = activity.email.trim().toLowerCase();
    if (!email)
        throw new Error('email is required');
    if (!activity.ruusterEvent)
        throw new Error('ruusterEvent is required');
    if (!activity.eventType &&
        !activity.tags?.length &&
        !activity.removeTags?.length &&
        !activity.note &&
        !activity.task) {
        throw new Error('activity must carry an event, tags, a note, or a task');
    }
    const personId = await findPersonIdByEmail(email);
    const propertyUrl = activity.property?.url;
    const metadata = {
        ...activity.metadata,
        ruusterEvent: activity.ruusterEvent,
        ...(propertyUrl ? { listingUrl: propertyUrl } : {}),
    };
    const property = activity.property
        ? stripUndefined({
            mlsNumber: activity.property.mlsNumber,
            address: activity.property.address,
            price: activity.property.price,
            propertyType: activity.property.propertyType,
        })
        : undefined;
    // Event goes out with the email even when no personId was found — the API
    // links/creates the person from the email on its side.
    if (activity.eventType) {
        await createEventRaw({
            type: activity.eventType,
            ...(personId ? { personId } : {}),
            email,
            ...(property ? { property } : {}),
            metadata,
        });
    }
    if (!personId) {
        // Without a person id there is nowhere to hang tags/notes/tasks. The
        // event itself still landed, so this is a warn, not a failure.
        logger.warn({ data: { email, ruusterEvent: activity.ruusterEvent } }, '[LeadActivity] No SureSend person for email — event sent, tags/note/task skipped');
        return { personId: null };
    }
    if (activity.tags?.length) {
        await applyTagsToPerson(personId, activity.tags);
    }
    if (activity.removeTags?.length) {
        await removeTagsFromPerson(personId, activity.removeTags);
    }
    if (activity.note) {
        const body = propertyUrl
            ? `${activity.note.body}\n\nListing: ${propertyUrl}`
            : activity.note.body;
        await createNoteForPerson(personId, activity.note.subject, body);
    }
    if (activity.task) {
        await createTaskForPerson(personId, activity.task.name, activity.task.type, activity.task.dueDateTime);
    }
    return { personId };
}
/**
 * Non-throwing variant for fire-and-forget call sites (auth, favorites,
 * search history, ...). On failure the activity is queued for retry and a
 * warn is logged — the HTTP request that triggered it always succeeds.
 */
export async function trackLeadActivitySafe(activity) {
    try {
        await trackLeadActivity(activity);
    }
    catch (err) {
        logger.warn({ err, data: { email: activity.email, ruusterEvent: activity.ruusterEvent } }, '[LeadActivity] SureSend sync failed — queued for retry');
        await enqueueFailedActivity(activity, err);
    }
}
//# sourceMappingURL=leadActivity.js.map