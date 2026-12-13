import { Router, Request, Response, NextFunction } from 'express'
import { requireAdminApi } from '../middleware/auth.js'
import { AnalyticsEventModel, type AnalyticsEventType } from '../models/AnalyticsEvent.js'

const router = Router()

// Public: track an event (called from frontend)
router.post('/track', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { type, path, sessionId, metadata } = req.body as {
      type: AnalyticsEventType
      path?: string
      sessionId?: string
      metadata?: Record<string, unknown>
    }

    const validTypes: AnalyticsEventType[] = [
      'pageview',
      'search',
      'propertyView',
      'inquiry',
      'assumable_calculator_viewed',
      'assumable_calculator_calculated',
      'assumable_contact_agent',
    ]
    if (!type || !validTypes.includes(type)) {
      res.status(400).json({ error: 'Invalid event type' })
      return
    }

    await AnalyticsEventModel.create({ type, path: path ?? '/', sessionId, metadata })
    res.status(201).json({ ok: true })
  } catch (err) {
    next(err)
  }
})

// Admin: dashboard summary — events per day for last N days, plus totals
router.get('/dashboard', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const days = Math.min(Number(req.query.days ?? 30), 90)
    const since = new Date()
    since.setDate(since.getDate() - days)
    since.setHours(0, 0, 0, 0)

    const types: AnalyticsEventType[] = ['pageview', 'search', 'propertyView', 'inquiry']

    // Aggregate per-day counts for each type
    const dailyAgg = await AnalyticsEventModel.aggregate([
      { $match: { createdAt: { $gte: since } } },
      {
        $group: {
          _id: {
            type: '$type',
            date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { '_id.date': 1 } },
    ])

    // Build date range array
    const dateRange: string[] = []
    for (let i = 0; i < days; i++) {
      const d = new Date(since)
      d.setDate(since.getDate() + i)
      dateRange.push(d.toISOString().slice(0, 10))
    }

    // Map into { date, pageview, search, propertyView, inquiry }[]
    const byDate: Record<string, Record<string, number>> = {}
    for (const date of dateRange) {
      byDate[date] = { pageview: 0, search: 0, propertyView: 0, inquiry: 0 }
    }
    for (const row of dailyAgg) {
      const date = row._id.date as string
      const type = row._id.type as string
      if (byDate[date]) {
        byDate[date][type] = row.count as number
      }
    }

    const chartData = dateRange.map((date) => ({
      date,
      visitors: byDate[date].pageview,
      searches: byDate[date].search,
      propertyViews: byDate[date].propertyView,
      inquiries: byDate[date].inquiry,
    }))

    // Totals
    const totalsAgg = await AnalyticsEventModel.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: '$type', count: { $sum: 1 } } },
    ])
    const totals: Record<string, number> = { pageview: 0, search: 0, propertyView: 0, inquiry: 0 }
    for (const row of totalsAgg) {
      totals[row._id as string] = row.count as number
    }

    // Previous period for comparison (delta %)
    const prevSince = new Date(since)
    prevSince.setDate(prevSince.getDate() - days)
    const prevTotalsAgg = await AnalyticsEventModel.aggregate([
      { $match: { createdAt: { $gte: prevSince, $lt: since } } },
      { $group: { _id: '$type', count: { $sum: 1 } } },
    ])
    const prevTotals: Record<string, number> = { pageview: 0, search: 0, propertyView: 0, inquiry: 0 }
    for (const row of prevTotalsAgg) {
      prevTotals[row._id as string] = row.count as number
    }

    res.json({
      days,
      chartData,
      totals: {
        visitors: totals.pageview,
        searches: totals.search,
        propertyViews: totals.propertyView,
        inquiries: totals.inquiry,
      },
      prevTotals: {
        visitors: prevTotals.pageview,
        searches: prevTotals.search,
        propertyViews: prevTotals.propertyView,
        inquiries: prevTotals.inquiry,
      },
    })
  } catch (err) {
    next(err)
  }
})

export default router
