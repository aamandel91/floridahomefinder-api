import { logger } from './instances.js'
import { enqueueFailedActivity } from './leadActivityQueue.js'
import { markFromRuusterEvent } from './suresendLeadFields.js'
import { emitLeadEvent, kindForActivity } from './leadEvents.js'
import {
  applyTagsToPerson,
  createEventRaw,
  createNoteForPerson,
  createTaskForPerson,
  findPersonIdByEmail,
  removeTagsFromPerson,
  type SureSendActivityProperty,
  type SureSendActivityTaskType,
} from './suresend.js'
import {
  enrichListing,
  fallbackEventMessage,
  listingEventMessage,
  listingLink,
  sureSendProperty,
} from './suresendEventDetails.js'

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
  url?: string
}

export type LeadActivity = {
  /** Lead email — the durable identifier across site_users and SureSend. */
  email: string
  /**
   * SureSend event type. Custom types are accepted verbatim (verified).
   * Optional: tag/note-only activities (e.g. repeat-view alerts) skip the
   * event to avoid double-counting events the pixel already sends.
   */
  eventType?: string
  /** Ruuster webhook name, e.g. 'lead.login'. Stored in event metadata. */
  ruusterEvent: string
  tags?: string[]
  /** Tags to REMOVE (30-day rule-tag expiry sweep). */
  removeTags?: string[]
  note?: { subject: string; body: string }
  task?: {
    name: string
    type: SureSendActivityTaskType
    dueDateTime?: string
  }
  property?: LeadActivityProperty
  /** Feed line. Defaults to a listing line, then the note subject. */
  message?: string
  /** Longer detail for the event (the note carries its own body). */
  description?: string
  /** Page the lead was on, when known. */
  pageUrl?: string
  /** SureSend `propertySearch` (city, code, minPrice, searchUrl, ...). */
  propertySearch?: Record<string, string | number | string[]>
  metadata?: Record<string, string | number | boolean>
}

/** Absolute listing URL for CRM links. /listing/<mls> resolves by MLS number. */
export function listingUrl(mlsNumber?: string): string | undefined {
  return listingLink(mlsNumber)
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  for (const key of Object.keys(obj)) {
    if (obj[key] === undefined) delete obj[key]
  }
  return obj
}

/**
 * Fire one lead activity. Throws on SureSend failure — callers that cannot
 * throw should use `trackLeadActivitySafe` instead.
 */
export async function trackLeadActivity(
  activity: LeadActivity,
): Promise<{ personId: string | null }> {
  const email = activity.email.trim().toLowerCase()
  if (!email) throw new Error('email is required')
  if (!activity.ruusterEvent) throw new Error('ruusterEvent is required')
  if (
    !activity.eventType &&
    !activity.tags?.length &&
    !activity.removeTags?.length &&
    !activity.note &&
    !activity.task
  ) {
    throw new Error('activity must carry an event, tags, a note, or a task')
  }

  const personId = await findPersonIdByEmail(email)

  const propertyUrl = activity.property?.url
  const metadata: Record<string, string | number | boolean> = {
    ...activity.metadata,
    ruusterEvent: activity.ruusterEvent,
    ...(propertyUrl ? { listingUrl: propertyUrl } : {}),
  }

  // Event goes out even when no personId was found: `person.emails` makes
  // SureSend match the contact by email (or create it).
  if (activity.eventType) {
    const known = activity.property
    const listing = known?.mlsNumber
      ? await enrichListing(
          stripUndefined({ ...known, mlsNumber: known.mlsNumber }),
        )
      : undefined
    const property = listing
      ? sureSendProperty(listing)
      : known
        ? stripUndefined({ ...known })
        : undefined
    const message =
      activity.message ||
      listingEventMessage(activity.eventType, listing || known) ||
      activity.note?.subject ||
      fallbackEventMessage(activity.eventType, activity.metadata)
    const description = activity.description
    await createEventRaw({
      type: activity.eventType,
      ...(personId ? { personId } : { person: { emails: [email] } }),
      ...(message ? { message } : {}),
      ...(description ? { description } : {}),
      ...(activity.pageUrl ? { pageUrl: activity.pageUrl } : {}),
      ...(property && Object.keys(property).length ? { property } : {}),
      ...(activity.propertySearch ? { propertySearch: activity.propertySearch } : {}),
      metadata,
    })
  }

  if (!personId) {
    // Without a person id there is nowhere to hang tags/notes/tasks. The
    // event itself still landed, so this is a warn, not a failure.
    logger.warn(
      { data: { email, ruusterEvent: activity.ruusterEvent } },
      '[LeadActivity] No SureSend person for email — event sent, tags/note/task skipped',
    )
    return { personId: null }
  }

  if (activity.tags?.length) {
    await applyTagsToPerson(personId, activity.tags)
  }

  if (activity.removeTags?.length) {
    await removeTagsFromPerson(personId, activity.removeTags)
  }

  if (activity.note) {
    const body = propertyUrl
      ? `${activity.note.body}\n\nListing: ${propertyUrl}`
      : activity.note.body
    await createNoteForPerson(personId, activity.note.subject, body)
  }

  if (activity.task) {
    await createTaskForPerson(
      personId,
      activity.task.name,
      activity.task.type,
      activity.task.dueDateTime,
    )
  }

  return { personId }
}

/**
 * Non-throwing variant for fire-and-forget call sites (auth, favorites,
 * search history, ...). On failure the activity is queued for retry and a
 * warn is logged — the HTTP request that triggered it always succeeds.
 */
export async function trackLeadActivitySafe(
  activity: LeadActivity,
): Promise<void> {
  void markFromRuusterEvent(activity.email, activity.ruusterEvent)
  const kind = kindForActivity(activity.ruusterEvent)
  if (kind) {
    void emitLeadEvent({
      kind,
      email: activity.email,
      ...(activity.property
        ? {
            property: {
              mlsNumber: activity.property.mlsNumber,
              address: activity.property.address,
              price: activity.property.price,
              url: activity.property.url,
            },
          }
        : {}),
      data: {
        ...activity.metadata,
        ...(activity.tags?.length ? { tags: activity.tags } : {}),
        ...(activity.removeTags?.length ? { removedTags: activity.removeTags } : {}),
        ...(activity.propertySearch ? { search: activity.propertySearch } : {}),
        ...(activity.pageUrl ? { pageUrl: activity.pageUrl } : {}),
      },
    })
  }
  try {
    await trackLeadActivity(activity)
  } catch (err) {
    logger.warn(
      { err, data: { email: activity.email, ruusterEvent: activity.ruusterEvent } },
      '[LeadActivity] SureSend sync failed — queued for retry',
    )
    await enqueueFailedActivity(activity, err)
  }
}
