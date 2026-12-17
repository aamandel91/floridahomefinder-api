/**
 * Lead intelligence (Ruuster parity), admin only, mounted at /admin:
 *   who to call        GET  /who-to-call, POST /who-to-call/run
 *   CRM changes        GET  /crm-changes, POST /crm-changes/preview,
 *                      POST /crm-changes/:id/apply {confirm:true},
 *                      POST /crm-changes/:id/cancel, POST /crm-changes/:id/undo
 *   lead webhooks      GET/POST /lead-webhooks, PATCH/DELETE /lead-webhooks/:id,
 *                      POST /lead-webhooks/:id/test, GET /lead-webhooks/:id/deliveries
 *   lead event feed    GET  /lead-events (admin view of the public feed)
 *   traffic + email    GET  /traffic-email-report?from=&to=
 */
import { Router, type NextFunction, type Request, type Response } from 'express'

import {
  applyCrmChange,
  cancelCrmChange,
  CrmChangeError,
  listCrmChanges,
  previewCrmChange,
  previewUndo,
} from '../services/crmChanges.js'
import {
  createWebhook,
  deleteWebhook,
  HIGH_VOLUME_KINDS,
  LEAD_EVENT_KINDS,
  LeadWebhookError,
  listDeliveries,
  listLeadEvents,
  listWebhooks,
  rotateWebhookSecret,
  testWebhook,
  updateWebhook,
} from '../services/leadEvents.js'
import { trafficEmailReport } from '../services/trafficEmailReport.js'
import { DEFAULT_CRITERIA, latestWhoToCall, runWhoToCall } from '../services/whoToCall.js'

const router = Router()

const who = (req: Request) => String(req.user?.email || req.user?.sub || 'admin')
const str = (v: unknown) => (typeof v === 'string' ? v : undefined)

function handle(fn: (req: Request, res: Response) => Promise<unknown>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = await fn(req, res)
      if (!res.headersSent) res.json(body)
    } catch (err) {
      if (err instanceof CrmChangeError || err instanceof LeadWebhookError) {
        res.status(400).json({ message: err.message })
        return
      }
      next(err)
    }
  }
}

// ── Who to call ──────────────────────────────────────────────────────────────

let whoToCallRunning: Promise<unknown> | null = null

router.get(
  '/who-to-call',
  handle(async () => ({ defaults: DEFAULT_CRITERIA, running: !!whoToCallRunning, latest: await latestWhoToCall() })),
)

/** Starts a run (SureSend lookups take a few minutes); poll GET /who-to-call. */
router.post(
  '/who-to-call/run',
  handle(async (req) => {
    if (!whoToCallRunning) {
      whoToCallRunning = runWhoToCall(req.body || {})
        .catch(() => undefined)
        .finally(() => {
          whoToCallRunning = null
        })
    }
    return { started: true }
  }),
)

// ── CRM changes (preview, then apply) ────────────────────────────────────────

router.get('/crm-changes', handle(async () => ({ changes: await listCrmChanges() })))
router.post('/crm-changes/preview', handle(async (req) => ({ change: await previewCrmChange(req.body || {}, who(req)) })))
router.post('/crm-changes/:id/apply', handle(async (req) => ({ change: await applyCrmChange(req.params.id!, req.body?.confirm) })))
router.post(
  '/crm-changes/:id/cancel',
  handle(async (req) => {
    await cancelCrmChange(req.params.id!)
    return { ok: true }
  }),
)
router.post('/crm-changes/:id/undo', handle(async (req) => ({ change: await previewUndo(req.params.id!, who(req)) })))

// ── Lead webhooks + feed ─────────────────────────────────────────────────────

router.get(
  '/lead-webhooks',
  handle(async () => ({ kinds: LEAD_EVENT_KINDS, highVolume: HIGH_VOLUME_KINDS, webhooks: await listWebhooks() })),
)
router.post('/lead-webhooks', handle(async (req) => ({ webhook: await createWebhook(req.body || {}, who(req)) })))
router.patch('/lead-webhooks/:id', handle(async (req) => ({ webhook: await updateWebhook(req.params.id!, req.body || {}) })))
router.delete(
  '/lead-webhooks/:id',
  handle(async (req) => {
    await deleteWebhook(req.params.id!)
    return { ok: true }
  }),
)
router.post('/lead-webhooks/:id/rotate-secret', handle(async (req) => ({ webhook: await rotateWebhookSecret(req.params.id!) })))
router.post('/lead-webhooks/:id/test', handle(async (req) => testWebhook(req.params.id!)))
router.get(
  '/lead-webhooks/:id/deliveries',
  handle(async (req) => ({ deliveries: await listDeliveries(req.params.id!, Number(req.query['limit']) || 50) })),
)

router.get(
  '/lead-events',
  handle(async (req) =>
    listLeadEvents({
      cursor: str(req.query['cursor']),
      since: str(req.query['since']),
      kinds: str(req.query['kinds'])?.split(','),
      email: str(req.query['email']),
      limit: Number(req.query['limit']) || 100,
    }),
  ),
)

// ── Traffic + email report ───────────────────────────────────────────────────

router.get(
  '/traffic-email-report',
  handle(async (req) => {
    try {
      return await trafficEmailReport(str(req.query['from']), str(req.query['to']))
    } catch (err) {
      if (err instanceof Error && /from must be before/.test(err.message)) throw new LeadWebhookError(err.message)
      throw err
    }
  }),
)

export default router
