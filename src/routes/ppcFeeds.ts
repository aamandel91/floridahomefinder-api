import crypto from 'node:crypto'
import { Router, Request, Response, NextFunction } from 'express'
import { requireAdminApi } from '../middleware/auth.js'
import { PPCFeedEntryModel } from '../models/PPCFeedEntry.js'

const router = Router()

/**
 * GET /api/ppc-feeds/entry/:key
 * Public — called by the frontend search page to resolve a feedKey into Repliers filters.
 */
router.get('/entry/:key', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const entry = await PPCFeedEntryModel.findOne({ key: req.params.key }).lean()
    if (!entry) return res.status(404).json({ message: 'Feed entry not found' })
    res.json({ filters: entry.filters, label: entry.label })
  } catch (err) {
    next(err)
  }
})

/**
 * GET /api/ppc-feeds/entries?feedName=...
 * Admin — list all saved feed entries, optionally filtered by feedName.
 */
router.get('/entries', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { feedName } = req.query
    const query = feedName ? { feedName: feedName as string } : {}
    const entries = await PPCFeedEntryModel.find(query).sort({ city: 1, subType: 1, neighborhood: 1 }).lean()
    res.json(entries)
  } catch (err) {
    next(err)
  }
})

/**
 * POST /api/ppc-feeds/entries
 * Admin — receive generated feed entries from the frontend, persist them.
 * Body: { feedName: string, entries: Array<{ label, url, path, city, neighborhood, subType, filters, listingCount }> }
 */
router.post('/entries', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { feedName = 'default', entries } = req.body as {
      feedName?: string
      entries: Array<{
        label: string
        url: string
        path: string
        city?: string
        neighborhood?: string
        subType?: string
        filters: Record<string, unknown>
        listingCount?: number
      }>
    }

    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ message: 'entries array is required' })
    }

    // Replace all entries for this feedName
    await PPCFeedEntryModel.deleteMany({ feedName })

    const docs = entries.map((e) => ({
      ...e,
      // Use a pre-assigned key from the frontend generator, or generate one here
      key: (e as any).key ?? crypto.randomBytes(6).toString('hex'),
      feedName,
    }))

    const created = await PPCFeedEntryModel.insertMany(docs)
    res.status(201).json(created)
  } catch (err) {
    next(err)
  }
})

/**
 * DELETE /api/ppc-feeds/entries?feedName=...
 * Admin — clear all entries for a feed (or all entries if feedName omitted).
 */
router.delete('/entries', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { feedName } = req.query
    const query = feedName ? { feedName: feedName as string } : {}
    const result = await PPCFeedEntryModel.deleteMany(query)
    res.json({ deleted: result.deletedCount })
  } catch (err) {
    next(err)
  }
})

export default router
