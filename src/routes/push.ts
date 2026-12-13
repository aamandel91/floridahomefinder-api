import { Router, type Request, type Response, type NextFunction } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { pushStatus, removeSubscription, saveSubscription, sendTestPush, vapidPublicKey } from '../services/pushAlerts.js'

/** Browser/phone push alerts for signed-in buyers. */
const router = Router()

function siteUserId(req: Request): string | null {
  if (req.user?.role !== 'site_user') return null
  const id = (req.user as { userId?: string | number }).userId ?? req.user.sub
  return id ? String(id) : null
}

router.get('/public-key', (_req, res) => {
  res.json({ publicKey: vapidPublicKey() })
})

router.get('/status', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = siteUserId(req)
    if (!id) return res.status(403).json({ message: 'Site users only' })
    res.json(await pushStatus(id))
  } catch (err) {
    next(err)
  }
})

router.post('/subscribe', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = siteUserId(req)
    if (!id) return res.status(403).json({ message: 'Site users only' })
    try {
      await saveSubscription(id, req.body?.subscription, req.headers['user-agent'])
    } catch {
      return res.status(400).json({ message: 'Invalid subscription' })
    }
    const sent = await sendTestPush(id)
    res.json({ ok: true, testSent: sent > 0 })
  } catch (err) {
    next(err)
  }
})

router.post('/unsubscribe', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = siteUserId(req)
    if (!id) return res.status(403).json({ message: 'Site users only' })
    if (typeof req.body?.endpoint === 'string') await removeSubscription(id, req.body.endpoint)
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

export default router
