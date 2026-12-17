import { Router, Request, Response, NextFunction } from 'express'
import config from '../config.js'
import { requireAuth, requireTeamApi } from '../middleware/auth.js'
import { leadRateLimit } from '../middleware/rateLimit.js'
import { ApiError } from '../lib/errors.js'
import {
  trackLeadActivity,
  trackLeadActivitySafe,
  type LeadActivity,
} from '../services/leadActivity.js'
import { buildShareActivity, isShareMethod } from '../services/shareActivity.js'
import { applyClickTag, listUsers, syncLead, type SureSendLeadInput } from '../services/suresend.js'
import { applyHomeownerTagIfMatched } from '../services/homeownerLookup.js'
import { addSellerSignalsNote } from '../services/sellerSignals.js'
import { sendLeadConfirmationEmail } from '../services/leadConfirmationEmail.js'
import { markLeadActivity } from '../services/suresendLeadFields.js'
import { logLeadForm } from '../services/adminStatsReport.js'
import { AI_ASSISTANT_SOURCE, isAiAssistant } from '../services/aiTraffic.js'
import { emitLeadEvent, kindForForm } from '../services/leadEvents.js'
import { textAgentAboutTour } from '../services/tourRequestText.js'
import { adCampaignTag, pageLeadMatch, recordRuleHits } from '../services/pageLeadTags.js'
import { afterOpenHouseSignIn } from '../services/openHouseVisitor.js'

const router = Router()

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/**
 * Internal-only guard for machine callers (lead-queue retry worker).
 * Same x-cron-secret convention as routes/cron.ts.
 */
function requireCronSecret(req: Request, res: Response, next: NextFunction) {
  const secret = config.cron.secret
  if (!secret) {
    res.status(503).json({ error: 'Cron secret not configured' })
    return
  }
  if (req.headers['x-cron-secret'] !== secret) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }
  next()
}

const TASK_TYPES = new Set(['call', 'email', 'todo', 'follow_up'])

function pickStrings(raw: Record<string, unknown>, keys: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of keys) {
    const v = asString(raw[k])
    if (v) out[k] = v
  }
  return out
}

function pickNumbers(raw: Record<string, unknown>, keys: string[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const k of keys) {
    const v = Number(raw[k])
    if (raw[k] != null && raw[k] !== '' && Number.isFinite(v) && v > 0) out[k] = v
  }
  return out
}

/** Validate a LeadActivity body. Throws ApiError(400) on bad input. */
function parseActivity(body: unknown): LeadActivity {
  const raw = (body || {}) as Record<string, unknown>
  const email = asString(raw['email'])
  const eventType = asString(raw['eventType'])
  const ruusterEvent = asString(raw['ruusterEvent'])
  if (!email) throw new ApiError('email is required', { status: 400 })
  if (!ruusterEvent) throw new ApiError('ruusterEvent is required', { status: 400 })

  const tags = Array.isArray(raw['tags'])
    ? (raw['tags'] as unknown[]).map(String).filter(Boolean)
    : undefined

  const removeTags = Array.isArray(raw['removeTags'])
    ? (raw['removeTags'] as unknown[]).map(String).filter(Boolean)
    : undefined

  const noteRaw = raw['note'] as Record<string, unknown> | undefined
  const noteSubject = asString(noteRaw?.['subject'])
  const noteBody = asString(noteRaw?.['body'])
  const note = noteSubject && noteBody ? { subject: noteSubject, body: noteBody } : undefined

  const taskRaw = raw['task'] as Record<string, unknown> | undefined
  const taskName = asString(taskRaw?.['name'])
  const taskType = asString(taskRaw?.['type'])
  const taskDue = asString(taskRaw?.['dueDateTime'])
  const task =
    taskName && taskType && TASK_TYPES.has(taskType)
      ? {
          name: taskName,
          type: taskType as 'call' | 'email' | 'todo' | 'follow_up',
          ...(taskDue ? { dueDateTime: taskDue } : {}),
        }
      : undefined

  const propRaw = raw['property'] as Record<string, unknown> | undefined
  const property = propRaw
    ? {
        ...(asString(propRaw['mlsNumber'])
          ? { mlsNumber: asString(propRaw['mlsNumber'])! }
          : {}),
        ...(asString(propRaw['address'])
          ? { address: asString(propRaw['address'])! }
          : {}),
        ...(typeof propRaw['price'] === 'number'
          ? { price: propRaw['price'] as number }
          : {}),
        ...(asString(propRaw['propertyType'])
          ? { propertyType: asString(propRaw['propertyType'])! }
          : {}),
        ...(asString(propRaw['url']) ? { url: asString(propRaw['url'])! } : {}),
        ...pickStrings(propRaw, ['street', 'city', 'state', 'zip', 'status', 'imageUrl']),
        ...pickNumbers(propRaw, ['beds', 'baths', 'sqft']),
      }
    : undefined
  const message = asString(raw['message'])
  const description = asString(raw['description'])
  const pageUrl = asString(raw['pageUrl'])
  const propertySearch =
    raw['propertySearch'] && typeof raw['propertySearch'] === 'object' && !Array.isArray(raw['propertySearch'])
      ? (raw['propertySearch'] as Record<string, string | number | string[]>)
      : undefined

  const metadata =
    raw['metadata'] && typeof raw['metadata'] === 'object' && !Array.isArray(raw['metadata'])
      ? (raw['metadata'] as Record<string, string | number | boolean>)
      : undefined

  const activity: LeadActivity = {
    email,
    ruusterEvent,
    ...(eventType ? { eventType } : {}),
    ...(tags?.length ? { tags } : {}),
    ...(removeTags?.length ? { removeTags } : {}),
    ...(note ? { note } : {}),
    ...(task ? { task } : {}),
    ...(property ? { property } : {}),
    ...(message ? { message } : {}),
    ...(description ? { description } : {}),
    ...(pageUrl ? { pageUrl } : {}),
    ...(propertySearch ? { propertySearch } : {}),
    ...(metadata ? { metadata } : {}),
  }
  if (!eventType && !tags?.length && !removeTags?.length && !note && !task) {
    throw new ApiError('activity must carry an event, tags, a note, or a task', {
      status: 400,
    })
  }
  return activity
}

/**
 * POST /api/suresend/activity — replay one lead activity (event + tags +
 * note + task). Internal: called by the frontend lead-queue retry worker
 * when draining queued 'lead_activity' items.
 */
router.post(
  '/activity',
  requireCronSecret,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const activity = parseActivity(req.body)
      const result = await trackLeadActivity(activity)
      res.json({ success: true, ...result })
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/users',
  requireTeamApi,
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const users = await listUsers()
      res.json({ users })
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/tag',
  leadRateLimit,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const email = asString(req.body?.email)
      const tag = asString(req.body?.tag)
      if (!email || !tag) {
        throw new ApiError('email and tag are required', { status: 400 })
      }
      const result = await applyClickTag(email, tag)
      res.json({ success: true, ...result })
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/lead',
  leadRateLimit,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body || {}
      const email = asString(body.email)
      const firstName = asString(body.firstName)
      const lastName = asString(body.lastName)
      const rawName = asString(body.name)
      // Name is optional (S-40): returning users may send none, and the CRM
      // name must not be overwritten with a fabricated one (including email).
      if (!email) {
        throw new ApiError('email is required', {
          status: 400,
        })
      }
      const formType = asString(body.formType)
      const phone = asString(body.phone)
      // Alert / notification leads always need a phone.
      if (formType === 'notification' && !phone) {
        throw new ApiError('phone is required', { status: 400 })
      }
      const name =
        rawName && rawName.toLowerCase() !== email.toLowerCase()
          ? rawName
          : undefined

      const input: SureSendLeadInput = {
        name,
        firstName,
        lastName,
        email,
        phone,
        message: asString(body.message),
        formType,
        source: asString(body.source),
        tags: Array.isArray(body.tags)
          ? body.tags.map(String).filter(Boolean)
          : undefined,
        assignedUserId: asString(body.assignedUserId),
        // Only the site's own server may name an open house host (it reassigns
        // pond contacts and texts agents), never a browser.
        hostAgentUserId:
          config.cron.secret && req.headers['x-cron-secret'] === config.cron.secret
            ? asString(body.hostAgentUserId)
            : undefined,
        referralAgent: asString(body.referralAgent),
        propertyAddress: asString(body.propertyAddress),
        mlsNumber: asString(body.mlsNumber),
        customFields:
          body.customFields && typeof body.customFields === 'object'
            ? body.customFields
            : undefined,
        consentText: asString(body.consentText),
        consentPolicyDate: asString(body.consentPolicyDate),
        intent: body.intent === 'identify' ? 'identify' : 'lead',
        trafficType: asString(body.trafficType),
        utm: body.utm && typeof body.utm === 'object' ? body.utm : undefined,
        gclid: asString(body.gclid),
        gbraid: asString(body.gbraid),
        wbraid: asString(body.wbraid),
        viewedListings: Array.isArray(body.viewedListings)
          ? body.viewedListings
          : undefined,
        websiteSessionNote: asString(body.websiteSessionNote),
      }

      // Admin > Lead Tags: add the tags (and agent) set for the page and form
      // the lead came from. The page path is sent on its own so this works on
      // any host; the landing_page URL is the fallback for older queued leads.
      const page = await pageLeadMatch(
        asString(body.pagePath) ??
          asString((body.customFields as Record<string, unknown> | undefined)?.['landing_page']),
        input.formType,
      )
      const adTag = adCampaignTag(input)
      const extraTags = [...page.tags, ...(adTag ? [adTag] : [])]
      if (extraTags.length) {
        input.tags = Array.from(new Set([...(input.tags || []), ...extraTags]))
      }
      if (page.assignedUserId) input.pageAgentUserId = page.assignedUserId
      const result = await syncLead(input)
      recordRuleHits(page.ruleIds)
      if (input.intent !== 'identify') {
        const tour = input.formType === 'tour_request'
          ? input.propertyAddress || (input.mlsNumber ? `MLS# ${input.mlsNumber}` : 'A home')
          : undefined
        void markLeadActivity(email, {
          type: tour ? 'Requested a tour' : 'Submitted a form',
          ...(tour ? { tourRequest: tour } : {}),
        })
        void logLeadForm(input.formType, isAiAssistant(input.utm?.source) ? AI_ASSISTANT_SOURCE : input.trafficType).catch((err) => console.error('[LeadFormLog] failed:', err))
        const kind = kindForForm(input.formType)
        if (kind) {
          void emitLeadEvent({
            kind,
            email,
            lead: { name: input.name || [input.firstName, input.lastName].filter(Boolean).join(' '), phone: input.phone },
            ...(input.mlsNumber || input.propertyAddress
              ? { property: { mlsNumber: input.mlsNumber, address: input.propertyAddress } }
              : {}),
            data: {
              formType: input.formType,
              message: input.message,
              crmPersonId: result.personId,
              trafficType: input.trafficType,
              utmSource: input.utm?.source,
              utmCampaign: input.utm?.campaign,
            },
          })
        }
      }
      // Home value estimate → check county property appraiser records and
      // apply "Homeowner (Public Record)" only on an exact owner-name match.
      // Fire-and-forget: never blocks or fails the lead submission.
      if (input.formType === 'estimate') {
        void applyHomeownerTagIfMatched(input).catch((err) =>
          console.error('[HomeownerLookup] failed:', err),
        )
        void addSellerSignalsNote(input).catch((err) =>
          console.error('[SellerSignals] failed:', err),
        )
      }
      void sendLeadConfirmationEmail(input).catch((err) =>
        console.error('[LeadConfirmationEmail] failed:', err),
      )
      if (input.formType === 'open_house' && input.intent !== 'identify') {
        void afterOpenHouseSignIn(input, result)
      }
      // Ruuster parity: text the agent right away. Never blocks the lead.
      if (input.formType === 'tour_request' && input.intent !== 'identify') {
        void textAgentAboutTour(input, result.assignedUserId).catch((err) =>
          console.error('[TourText] failed:', err),
        )
      }
      const { assignedUserId: _assignee, openHouse: _openHouse, ...publicResult } = result
      res.json({ success: true, ...publicResult })
    } catch (err) {
      next(err)
    }
  },
)

/**
 * Ruuster parity — "share" event for logged-in site users.
 * The recipient identity comes from the verified site token, never the body.
 */
router.post(
  '/share',
  requireAuth,
  leadRateLimit,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.user?.role !== 'site_user') {
        throw new ApiError('Forbidden', { status: 403 })
      }
      const email = asString(req.user.email)
      if (!email) {
        throw new ApiError('Authenticated user has no email', { status: 400 })
      }
      const body = (req.body || {}) as Record<string, unknown>
      const mlsNumber = asString(body['mlsNumber'])
      const method = body['method']
      if (!mlsNumber) {
        throw new ApiError('mlsNumber is required', { status: 400 })
      }
      if (!isShareMethod(method)) {
        throw new ApiError('method must be share_sheet or copy_link', {
          status: 400,
        })
      }
      const price = Number(body['price'])

      await trackLeadActivitySafe(
        buildShareActivity({
          email,
          mlsNumber,
          method,
          address: asString(body['address']),
          price: Number.isFinite(price) && price > 0 ? price : undefined,
        }),
      )
      res.json({ success: true })
    } catch (err) {
      next(err)
    }
  },
)

export default router
