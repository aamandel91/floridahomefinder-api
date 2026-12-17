/**
 * Admin panel tools: background jobs, lead activity, reverse prospecting.
 * Mounted at /admin behind requireAdminApi (see routes/index.ts).
 */
import { Router, Request, Response, NextFunction } from 'express'
import mongoose from 'mongoose'
import config from '../config.js'
import { CronRunModel } from '../models/CronRun.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { LeadViewEventModel } from '../models/LeadViewEvent.js'
import { SavedSearchModel } from '../models/SavedSearch.js'
import { MANUAL_RUN_HEADER } from '../lib/cronRuns.js'
import { liveEmailSchedule } from '../lib/inProcessCrons.js'

const router = Router()

// ── Background jobs ──────────────────────────────────────────────────────────

/** Backend jobs the admin can start by hand (each is POST /api/cron/<job>). */
export const BACKEND_RUNNABLE_JOBS = [
  'listings-sync',
  'listings-sitemap-es-refresh',
  'city-page-data-sync',
  'market-stats-sync',
  'neighborhood-stats-sync',
  'community-alias-sync',
  'lead-tag-sweep',
  'club-listings-warm',
  'home-value-updates',
  'saved-search-digest',
  'reverse-prospecting',
]

router.get('/jobs', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
    const [latest, failures] = await Promise.all([
      CronRunModel.aggregate([
        { $sort: { startedAt: -1 } },
        {
          $group: {
            _id: { job: '$job', source: '$source' },
            last: { $first: '$$ROOT' },
            lastOk: { $max: { $cond: [{ $eq: ['$status', 'ok'] }, '$startedAt', null] } },
          },
        },
      ]),
      CronRunModel.aggregate([
        { $match: { status: 'failed', startedAt: { $gte: since } } },
        { $group: { _id: { job: '$job', source: '$source' }, count: { $sum: 1 } } },
      ]),
    ])
    const failCount = new Map(failures.map((f) => [`${f._id.source}:${f._id.job}`, f.count as number]))
    const c = config.cron
    res.json({
      runs: latest.map((r) => ({
        job: r._id.job,
        source: r._id.source,
        lastRun: {
          status: r.last.status,
          httpStatus: r.last.httpStatus ?? null,
          trigger: r.last.trigger ?? null,
          error: r.last.error ?? null,
          startedAt: r.last.startedAt,
          durationMs: r.last.durationMs ?? null,
        },
        lastOkAt: r.lastOk ?? null,
        failuresLast7Days: failCount.get(`${r._id.source}:${r._id.job}`) ?? 0,
      })),
      // Schedules of the jobs that run inside the backend itself (not Vercel).
      backendSchedules: [
        { job: 'lead-tag-sweep', enabled: c.leadTagSweep.enabled, schedule: c.leadTagSweep.schedule, timezone: c.leadTagSweep.timezone },
        { job: 'home-value-updates', enabled: c.homeValueUpdates.enabled, schedule: liveEmailSchedule('home-value-updates') ?? c.homeValueUpdates.schedule, timezone: c.homeValueUpdates.timezone },
        { job: 'saved-search-digest', enabled: c.savedSearchDigest.enabled, schedule: c.savedSearchDigest.schedule, timezone: c.savedSearchDigest.timezone },
        { job: 'club-listings-warm', enabled: process.env.NODE_ENV === 'production', schedule: '*/15 * * * *', timezone: 'UTC' },
        { job: 'open-house-emails', enabled: process.env.NODE_ENV === 'production' && process.env['CRON_OPEN_HOUSE_EMAILS_ENABLED'] !== 'false', schedule: liveEmailSchedule('open-house-emails') ?? '0 9 * * 5', timezone: 'America/New_York' },
        { job: 'saved-home-alerts', enabled: process.env.NODE_ENV === 'production' && process.env['CRON_SAVED_HOME_ALERTS_ENABLED'] !== 'false', schedule: '40 8-20 * * *', timezone: 'America/New_York' },
      ],
      runnable: BACKEND_RUNNABLE_JOBS,
    })
  } catch (err) {
    next(err)
  }
})

router.get('/jobs/:job/runs', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const runs = await CronRunModel.find({ job: String(req.params['job']) })
      .sort({ startedAt: -1 })
      .limit(25)
      .lean()
    res.json({
      runs: runs.map((r) => ({
        source: r.source,
        status: r.status,
        httpStatus: r.httpStatus ?? null,
        trigger: r.trigger ?? null,
        error: r.error ?? null,
        startedAt: r.startedAt,
        durationMs: r.durationMs ?? null,
      })),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/jobs/:job/run', async (req: Request, res: Response) => {
  const job = String(req.params['job'])
  if (!BACKEND_RUNNABLE_JOBS.includes(job)) {
    res.status(404).json({ message: 'Unknown backend job' })
    return
  }
  if (!config.cron.secret) {
    res.status(503).json({ message: 'CRON_SECRET is not set on the backend' })
    return
  }
  // Same path the schedule uses. Wait briefly so quick jobs report their result;
  // slower ones keep running and show up on the Jobs page when done.
  try {
    const r = await fetch(`http://127.0.0.1:${config.app.port}/api/cron/${job}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-cron-secret': config.cron.secret,
        [MANUAL_RUN_HEADER]: 'manual',
      },
      body: '{}',
      signal: AbortSignal.timeout(10_000),
    })
    res.json({ status: r.status === 202 ? 'started' : r.ok ? 'ok' : 'failed', httpStatus: r.status })
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      res.json({ status: 'started' })
      return
    }
    res.status(502).json({ message: 'Could not start the job' })
  }
})

// ── Lead activity (FHF's own site data) ──────────────────────────────────────

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

router.get('/lead-activity', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const days = Math.min(365, Math.max(1, Number(req.query['days']) || 30))
    const limit = Math.min(100, Math.max(1, Number(req.query['limit']) || 50))
    const page = Math.max(1, Number(req.query['page']) || 1)
    const q = String(req.query['q'] ?? '').trim().slice(0, 100)
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)

    const filter: Record<string, unknown> = {}
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i')
      filter['$or'] = [{ email: rx }, { name: rx }, { phone: rx }]
    }

    const [total, users] = await Promise.all([
      SiteUserModel.countDocuments(filter),
      SiteUserModel.find(filter)
        .select('email name phone favorites lastActivityAt createdAt')
        .sort({ lastActivityAt: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ])
    const ids = users.map((u) => u._id)
    const [views, searches] = await Promise.all([
      LeadViewEventModel.aggregate([
        { $match: { userId: { $in: ids }, viewedAt: { $gte: since } } },
        { $group: { _id: '$userId', views: { $sum: 1 }, homes: { $addToSet: '$mlsNumber' }, lastViewAt: { $max: '$viewedAt' } } },
      ]),
      SavedSearchModel.aggregate([
        { $match: { userId: { $in: ids } } },
        { $group: { _id: '$userId', count: { $sum: 1 } } },
      ]),
    ])
    const viewMap = new Map(views.map((v) => [String(v._id), v]))
    const searchMap = new Map(searches.map((s) => [String(s._id), s.count as number]))

    res.json({
      total,
      page,
      limit,
      days,
      users: users.map((u) => {
        const v = viewMap.get(String(u._id))
        return {
          id: String(u._id),
          email: u.email,
          name: u.name ?? null,
          phone: u.phone ?? null,
          createdAt: u.createdAt,
          lastActivityAt: u.lastActivityAt ?? null,
          views: v?.views ?? 0,
          homesViewed: v?.homes?.length ?? 0,
          lastViewAt: v?.lastViewAt ?? null,
          favorites: Array.isArray(u.favorites) ? u.favorites.length : 0,
          savedSearches: searchMap.get(String(u._id)) ?? 0,
        }
      }),
    })
  } catch (err) {
    next(err)
  }
})

router.get('/lead-activity/:userId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params['userId'])
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'Lead not found' })
      return
    }
    const user = await SiteUserModel.findById(id)
      .select('email name phone favorites searchHistory lastActivityAt createdAt')
      .lean()
    if (!user) {
      res.status(404).json({ message: 'Lead not found' })
      return
    }
    const [views, savedSearches] = await Promise.all([
      LeadViewEventModel.find({ userId: user._id })
        .select('mlsNumber label zip forRent viewedAt')
        .sort({ viewedAt: -1 })
        .limit(100)
        .lean(),
      SavedSearchModel.find({ userId: user._id })
        .select('name filters alertFrequency createdAt lastDigestAt')
        .sort({ createdAt: -1 })
        .lean(),
    ])
    const history = Array.isArray(user.searchHistory) ? user.searchHistory : []
    res.json({
      id: String(user._id),
      email: user.email,
      name: user.name ?? null,
      phone: user.phone ?? null,
      createdAt: user.createdAt,
      lastActivityAt: user.lastActivityAt ?? null,
      views: views.map((v) => ({
        mlsNumber: v.mlsNumber,
        label: v.label ?? null,
        zip: v.zip ?? null,
        forRent: v.forRent,
        viewedAt: v.viewedAt,
      })),
      favorites: Array.isArray(user.favorites) ? user.favorites : [],
      savedSearches: savedSearches.map((s) => ({
        id: String(s._id),
        name: s.name,
        filters: s.filters ?? null,
        alertFrequency: s.alertFrequency,
        createdAt: s.createdAt,
        lastDigestAt: s.lastDigestAt ?? null,
      })),
      // Newest first already; property views are in `views` above.
      searchHistory: history
        .filter((h) => ((h as { filters?: { type?: string } })?.filters?.type ?? '') !== 'property_view')
        .slice(0, 50),
    })
  } catch (err) {
    next(err)
  }
})

// ── Reverse prospecting results ──────────────────────────────────────────────

/**
 * Reads the reverse_prospect_hits collection the daily reverse-prospecting
 * job writes. Read directly so this page works whether or not that job's
 * code is deployed yet (empty until it runs).
 */
router.get('/reverse-prospecting', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const db = mongoose.connection.db
    if (!db) {
      res.status(503).json({ message: 'Database not connected' })
      return
    }
    const hits = db.collection('reverse_prospect_hits')
    const days = await hits
      .aggregate([
        {
          $group: {
            _id: '$runDay',
            hits: { $sum: 1 },
            leads: { $addToSet: '$email' },
            delivered: { $sum: { $cond: ['$delivered', 1, 0] } },
          },
        },
        { $sort: { _id: -1 } },
        { $limit: 30 },
      ])
      .toArray()
    const requested = String(req.query['day'] ?? '')
    const day = /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : (days[0]?._id as string | undefined)
    const rows = day
      ? await hits
          .find({ runDay: day })
          .project({ email: 1, mlsNumber: 1, listPrice: 1, trigger: 1, reasons: 1, sources: 1, address: 1, delivered: 1, assignedUserId: 1 })
          .sort({ email: 1 })
          .limit(500)
          .toArray()
      : []
    res.json({
      liveMode: process.env['REVERSE_PROSPECTING_LIVE'] === '1',
      days: days.map((d) => ({ day: d._id, hits: d.hits, leads: (d.leads as string[]).length, delivered: d.delivered })),
      day: day ?? null,
      hits: rows.map((h) => ({
        email: h['email'],
        mlsNumber: h['mlsNumber'],
        listPrice: h['listPrice'] ?? null,
        trigger: h['trigger'] ?? null,
        reasons: h['reasons'] ?? [],
        sources: h['sources'] ?? [],
        address: h['address'] ?? null,
        delivered: Boolean(h['delivered']),
        assignedUserId: h['assignedUserId'] ?? null,
      })),
    })
  } catch (err) {
    next(err)
  }
})

export default router
