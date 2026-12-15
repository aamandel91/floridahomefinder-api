import { Router, Request, Response, NextFunction } from 'express'
import joi from 'joi'
import { requireAdminApi } from '../middleware/auth.js'
import { LeadTagRuleModel } from '../models/LeadTagRule.js'
import {
  MAX_TAGS_PER_RULE,
  MAX_TAG_LENGTH,
  cleanTags,
  clearPageTagCache,
  normalizePagePath,
  pageLeadTags,
} from '../services/pageLeadTags.js'

/**
 * Admin > Lead Tags: SureSend tags added to every lead from a page.
 *
 *   GET    /lead-tag-rules              every rule
 *   PUT    /lead-tag-rules              save { kind, key, label, tags } (no tags = remove)
 *   DELETE /lead-tag-rules/:id          remove a rule
 *   GET    /lead-tag-rules/test?path=   which tags a lead on that page would get
 */
const router = Router()
router.use(requireAdminApi)

const slug = joi.string().trim().lowercase().max(120).pattern(/^[a-z0-9]+(-[a-z0-9]+)*$/)

const ruleSchema = joi.object({
  kind: joi.string().valid('city', 'niche', 'neighborhood', 'shul', 'path').required(),
  key: joi.alternatives().conditional('kind', {
    switch: [
      { is: 'neighborhood', then: joi.string().trim().lowercase().max(200).pattern(/^[a-z0-9-]+\/[a-z0-9-]+$/).required() },
      { is: 'path', then: joi.string().trim().max(200).required() },
    ],
    otherwise: slug.required(),
  }),
  label: joi.string().trim().min(1).max(120).required(),
  tags: joi.array().items(joi.string().max(200)).max(50).required(),
})

router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const rules = await LeadTagRuleModel.find({}).sort({ kind: 1, label: 1 }).lean()
    res.json({ rules, limits: { tagsPerRule: MAX_TAGS_PER_RULE, tagLength: MAX_TAG_LENGTH } })
  } catch (err) {
    next(err)
  }
})

router.get('/test', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const path = normalizePagePath(String(req.query['path'] ?? ''))
    if (!path) return res.status(400).json({ error: 'Enter a page address that starts with /' })
    clearPageTagCache()
    res.json({ path, tags: await pageLeadTags(path) })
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
    const tags = cleanTags(value.tags)
    clearPageTagCache()
    if (!tags.length) {
      await LeadTagRuleModel.deleteOne({ kind: value.kind, key })
      return res.json({ rule: null })
    }
    const rule = await LeadTagRuleModel.findOneAndUpdate(
      { kind: value.kind, key },
      { $set: { label: value.label, tags } },
      { upsert: true, new: true, runValidators: true },
    ).lean()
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
