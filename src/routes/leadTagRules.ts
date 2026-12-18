import { Router, Request, Response, NextFunction } from 'express'
import joi from 'joi'
import mongoose from 'mongoose'
import { requireAdminApi } from '../middleware/auth.js'
import { LeadTagRuleModel } from '../models/LeadTagRule.js'
import { LeadTagHitModel } from '../models/LeadTagHit.js'
import {
  FORM_GROUPS,
  MAX_TAGS_PER_RULE,
  MAX_TAG_LENGTH,
  cleanTags,
  clearPageTagCache,
  normalizePagePath,
  pageLeadMatch,
} from '../services/pageLeadTags.js'
import { listTagNames, listUsers } from '../services/suresend.js'

/**
 * Admin > Lead Tags: SureSend tags (and an agent) for every lead from a page.
 *
 *   GET    /lead-tag-rules              every rule, with forms sent in the last 30 days
 *   GET    /lead-tag-rules/options      SureSend tag names, SureSend users, form groups
 *   PUT    /lead-tag-rules              save { kind, key, label, forms, tags, assignedUserId }
 *                                       (no tags and no agent = remove)
 *   DELETE /lead-tag-rules/:id          remove a rule
 *   GET    /lead-tag-rules/test?path=&form=   what a lead on that page would get
 */
const router = Router()
router.use(requireAdminApi)

const slug = joi.string().trim().lowercase().max(120).pattern(/^[a-z0-9]+(-[a-z0-9]+)*$/)
const formGroup = joi.string().valid(...Object.keys(FORM_GROUPS))

const ruleSchema = joi.object({
  /** Set when editing a rule, so changing its forms moves it instead of copying it. */
  id: joi.string().hex().length(24),
  kind: joi.string().valid('city', 'niche', 'neighborhood', 'shul', 'path').required(),
  key: joi.alternatives().conditional('kind', {
    switch: [
      { is: 'neighborhood', then: joi.string().trim().lowercase().max(200).pattern(/^[a-z0-9-]+\/[a-z0-9-]+$/).required() },
      { is: 'path', then: joi.string().trim().max(200).required() },
    ],
    otherwise: slug.required(),
  }),
  label: joi.string().trim().min(1).max(120).required(),
  forms: joi.array().items(formGroup).max(Object.keys(FORM_GROUPS).length).default([]),
  tags: joi.array().items(joi.string().max(200)).max(50).required(),
  assignedUserId: joi.string().trim().max(120).allow('', null),
})

/** SureSend lookups are slow (thousands of tags): keep them 10 minutes. */
const OPTIONS_CACHE_MS = 10 * 60_000
let tagCache: { at: number; names: string[] } | null = null
let userCache: { at: number; users: Array<{ id: string; name: string }> } | null = null

async function suresendTags(fresh = false): Promise<string[]> {
  if (!fresh && tagCache && Date.now() - tagCache.at < OPTIONS_CACHE_MS) return tagCache.names
  tagCache = { at: Date.now(), names: await listTagNames() }
  return tagCache.names
}

async function suresendUsers(): Promise<Array<{ id: string; name: string }>> {
  if (userCache && Date.now() - userCache.at < OPTIONS_CACHE_MS) return userCache.users
  const users = (await listUsers()).map((u) => ({
    id: u.id,
    name: `${u.firstName} ${u.lastName}`.trim() || u.email || u.id,
  }))
  userCache = { at: Date.now(), users }
  return users
}

const DAY_MS = 24 * 60 * 60 * 1000

router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const rules = await LeadTagRuleModel.find({}).sort({ kind: 1, label: 1, formsKey: 1 }).lean()
    const since = new Date(Date.now() - 30 * DAY_MS)
    const counts = await LeadTagHitModel.aggregate<{ _id: mongoose.Types.ObjectId; n: number }>([
      { $match: { at: { $gte: since } } },
      { $group: { _id: '$ruleId', n: { $sum: 1 } } },
    ])
    const byRule = new Map(counts.map((c) => [String(c._id), c.n]))
    res.json({
      rules: rules.map((r) => ({ ...r, leads30d: byRule.get(String(r._id)) ?? 0 })),
      limits: { tagsPerRule: MAX_TAGS_PER_RULE, tagLength: MAX_TAG_LENGTH },
    })
  } catch (err) {
    next(err)
  }
})

router.get('/options', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const [tags, users] = await Promise.all([
      suresendTags(req.query['fresh'] === '1'),
      suresendUsers().catch(() => []),
    ])
    res.json({
      tags,
      users,
      forms: Object.entries(FORM_GROUPS).map(([value, def]) => ({ value, label: def.label })),
    })
  } catch (err) {
    next(err)
  }
})

router.get('/test', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const path = normalizePagePath(String(req.query['path'] ?? ''))
    if (!path) return res.status(400).json({ error: 'Enter a page address that starts with /' })
    const group = String(req.query['form'] ?? '')
    const formType = FORM_GROUPS[group]?.formTypes[0]
    clearPageTagCache()
    const match = await pageLeadMatch(path, formType)
    const agent = match.assignedUserId
      ? (await suresendUsers().catch(() => [])).find((u) => u.id === match.assignedUserId)
      : undefined
    res.json({
      path,
      tags: match.tags,
      ...(match.assignedUserId ? { agent: agent?.name ?? match.assignedUserId } : {}),
    })
  } catch (err) {
    next(err)
  }
})

router.put('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = ruleSchema.validate(req.body ?? {})
    if (error) return res.status(400).json({ error: error.message })
    let key: string = value.key
    if (value.kind === 'path') {
      const path = normalizePagePath(key)
      if (!path || path === '/') {
        return res.status(400).json({ error: 'Enter one page address that starts with /, like /sell' })
      }
      key = path
    }
    const forms = Array.from(new Set<string>(value.forms)).sort()
    const formsKey = forms.join(',')

    // Only tags that already exist in SureSend, spelled the way SureSend has them.
    let tags = cleanTags(value.tags)
    if (tags.length) {
      let known: string[]
      try {
        known = await suresendTags()
      } catch (err) {
        console.error('[LeadTagRules] SureSend tag list failed:', err)
        return res.status(503).json({ error: 'Could not load your SureSend tags. Try again in a minute.' })
      }
      let byLower = new Map(known.map((t) => [t.toLowerCase(), t]))
      if (tags.some((t) => !byLower.has(t.toLowerCase()))) {
        // A tag made in SureSend a moment ago: look once more before refusing.
        byLower = new Map((await suresendTags(true)).map((t) => [t.toLowerCase(), t]))
      }
      const missing = tags.filter((t) => !byLower.has(t.toLowerCase()))
      if (missing.length) {
        return res.status(400).json({
          error: `Not a SureSend tag: ${missing.join(', ')}. Make the tag in SureSend first, then pick it here.`,
        })
      }
      tags = tags.map((t) => byLower.get(t.toLowerCase())!)
    }

    let assignedUserId: string | undefined = value.assignedUserId || undefined
    let assignedUserName: string | undefined
    if (assignedUserId) {
      const user = (await suresendUsers()).find((u) => u.id === assignedUserId)
      if (!user) return res.status(400).json({ error: 'That agent is not a SureSend user' })
      assignedUserName = user.name
    }

    clearPageTagCache()
    const filter = { kind: value.kind, key, formsKey }
    if (!tags.length && !assignedUserId) {
      await LeadTagRuleModel.deleteOne(value.id ? { _id: value.id } : filter)
      return res.json({ rule: null })
    }
    const update = {
      $set: { ...filter, label: value.label, forms, tags, ...(assignedUserId ? { assignedUserId, assignedUserName } : {}) },
      ...(assignedUserId ? {} : { $unset: { assignedUserId: '', assignedUserName: '' } }),
    }
    let rule
    try {
      rule = value.id
        ? await LeadTagRuleModel.findByIdAndUpdate(value.id, update, { returnDocument: 'after', runValidators: true }).lean()
        : await LeadTagRuleModel.findOneAndUpdate(filter, update, { upsert: true, returnDocument: 'after', runValidators: true }).lean()
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        return res.status(400).json({ error: 'This page already has tags for those forms. Edit that row instead.' })
      }
      throw err
    }
    if (!rule) return res.status(404).json({ error: 'That row was removed. Reload the page.' })
    res.json({ rule })
  } catch (err) {
    next(err)
  }
})

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params['id'])
    if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(400).json({ error: 'Invalid id' })
    await LeadTagRuleModel.deleteOne({ _id: id })
    clearPageTagCache()
    res.json({ success: true })
  } catch (err) {
    next(err)
  }
})

export default router
