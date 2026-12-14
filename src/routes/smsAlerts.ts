import { Router, type Request, type Response, type NextFunction } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { optInSmsAlerts, optOutSmsAlerts, smsAlertStatus } from '../services/smsAlerts.js'

/** Saved-search text alerts for signed-in buyers (their own opt-in). */
const router = Router()

function siteUserId(req: Request): string | null {
  if (req.user?.role !== 'site_user') return null
  const id = (req.user as { userId?: string | number }).userId ?? req.user.sub
  return id ? String(id) : null
}

router.get('/status', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = siteUserId(req)
    if (!id) return res.status(403).json({ message: 'Site users only' })
    res.json(await smsAlertStatus(id))
  } catch (err) {
    next(err)
  }
})

/** body: { phone, consentText } — consentText is the exact wording the buyer agreed to. */
router.post('/opt-in', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = siteUserId(req)
    if (!id) return res.status(403).json({ message: 'Site users only' })
    const result = await optInSmsAlerts(id, { phone: req.body?.phone, consentText: req.body?.consentText, ip: req.ip })
    if ('reason' in result) return res.status(400).json({ message: result.reason })
    res.json({ optedIn: true, phone: result.phone })
  } catch (err) {
    next(err)
  }
})

router.post('/opt-out', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = siteUserId(req)
    if (!id) return res.status(403).json({ message: 'Site users only' })
    await optOutSmsAlerts(id)
    res.json({ optedIn: false })
  } catch (err) {
    next(err)
  }
})

export default router
