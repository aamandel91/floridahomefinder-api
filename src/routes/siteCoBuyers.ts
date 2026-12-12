import { Router, type Request, type Response, type NextFunction } from 'express'
import mongoose from 'mongoose'

import { requireAuth } from '../middleware/auth.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { trackLeadActivitySafe } from '../services/leadActivity.js'
import {
  MAX_CO_BUYERS,
  buildCoBuyerLinkedActivity,
  displayFirstName,
  isInviteToken,
  newInviteToken,
} from '../services/coBuyers.js'

/**
 * Shared favorites ("shop together"), mounted at /auth/site-favorites/co-buyers.
 *   GET    /                → my invite token + linked co-buyers' favorites
 *   POST   /invite          → create (or return) my invite token
 *   GET    /invite/:token   → inviter's first name (no login needed)
 *   POST   /join/:token     → link me with the inviter (both directions)
 *   DELETE /:userId         → unlink (both directions)
 */
const router = Router()

function siteUserId(req: Request, res: Response): string | null {
  if (req.user?.role !== 'site_user' || !req.user.userId) {
    res.status(403).json({ message: 'Not a site user' })
    return null
  }
  return String(req.user.userId)
}

router.get('/', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = siteUserId(req, res)
    if (!id) return
    const me = await SiteUserModel.findById(id).select('coBuyerInviteToken coBuyerIds').lean()
    if (!me) return res.status(404).json({ message: 'User not found' })
    const partners = await SiteUserModel.find({ _id: { $in: me.coBuyerIds ?? [] } })
      .select('name favorites')
      .lean()
    res.json({
      inviteToken: me.coBuyerInviteToken ?? null,
      coBuyers: partners.map((p) => ({
        id: String(p._id),
        name: displayFirstName(p.name),
        favorites: p.favorites ?? [],
      })),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/invite', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = siteUserId(req, res)
    if (!id) return
    const me = await SiteUserModel.findById(id).select('coBuyerInviteToken').lean()
    if (!me) return res.status(404).json({ message: 'User not found' })
    if (me.coBuyerInviteToken) return res.json({ token: me.coBuyerInviteToken })
    const token = newInviteToken()
    await SiteUserModel.updateOne({ _id: id }, { $set: { coBuyerInviteToken: token } })
    res.json({ token })
  } catch (err) {
    next(err)
  }
})

router.get('/invite/:token', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isInviteToken(req.params.token)) return res.status(404).json({ message: 'Invite not found' })
    const owner = await SiteUserModel.findOne({ coBuyerInviteToken: req.params.token })
      .select('name')
      .lean()
    if (!owner) return res.status(404).json({ message: 'Invite not found' })
    res.json({ inviterName: displayFirstName(owner.name) })
  } catch (err) {
    next(err)
  }
})

router.post('/join/:token', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = siteUserId(req, res)
    if (!id) return
    if (!isInviteToken(req.params.token)) return res.status(404).json({ message: 'Invite not found' })
    const [owner, me] = await Promise.all([
      SiteUserModel.findOne({ coBuyerInviteToken: req.params.token }).select('name email coBuyerIds'),
      SiteUserModel.findById(id).select('name email coBuyerIds'),
    ])
    if (!owner || !me) return res.status(404).json({ message: 'Invite not found' })
    if (String(owner._id) === id) {
      return res.status(400).json({ message: 'This is your own invite link. Send it to your co-buyer.' })
    }
    const already = (me.coBuyerIds ?? []).some((c) => String(c) === String(owner._id))
    if (!already) {
      if ((me.coBuyerIds ?? []).length >= MAX_CO_BUYERS || (owner.coBuyerIds ?? []).length >= MAX_CO_BUYERS) {
        return res.status(409).json({ message: `A list can be shared with up to ${MAX_CO_BUYERS} people.` })
      }
      await Promise.all([
        SiteUserModel.updateOne({ _id: me._id }, { $addToSet: { coBuyerIds: owner._id } }),
        SiteUserModel.updateOne({ _id: owner._id }, { $addToSet: { coBuyerIds: me._id } }),
      ])
      for (const [a, b] of [[me, owner], [owner, me]] as const) {
        void trackLeadActivitySafe(
          buildCoBuyerLinkedActivity({ email: a.email, partnerName: b.name, partnerEmail: b.email }),
        )
      }
    }
    res.json({ ok: true, inviterName: displayFirstName(owner.name) })
  } catch (err) {
    next(err)
  }
})

router.delete('/:userId', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = siteUserId(req, res)
    if (!id) return
    if (!mongoose.isValidObjectId(req.params.userId)) {
      return res.status(400).json({ message: 'Invalid co-buyer' })
    }
    await Promise.all([
      SiteUserModel.updateOne({ _id: id }, { $pull: { coBuyerIds: req.params.userId } }),
      SiteUserModel.updateOne({ _id: req.params.userId }, { $pull: { coBuyerIds: id } }),
    ])
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

export default router
