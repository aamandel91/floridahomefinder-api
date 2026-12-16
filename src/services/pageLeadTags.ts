import { LeadTagRuleModel, type LeadTagRuleKind } from '../models/LeadTagRule.js'
import { LeadTagHitModel } from '../models/LeadTagHit.js'

/**
 * Per-page lead tags (AgentLoft-style "Lead Tags"). An admin sets tags (and
 * optionally an agent) for a city, niche, neighborhood page, Walk to Shul page
 * or any web address, for every form or only some forms; every lead from a
 * matching page and form gets those tags in SureSend, on top of the tags the
 * site already sends.
 */

export interface PageTagRule {
  id?: string
  kind: LeadTagRuleKind
  key: string
  tags: string[]
  /** Form groups (FORM_GROUPS keys); empty = every form. */
  forms?: string[]
  assignedUserId?: string
}

export const MAX_TAGS_PER_RULE = 10
export const MAX_TAG_LENGTH = 60

/** Form groups an admin can pick, and the site's formTypes in each. */
export const FORM_GROUPS: Record<string, { label: string; formTypes: string[] }> = {
  signup: { label: 'Sign-up', formTypes: ['registration'] },
  tour: { label: 'Tour request', formTypes: ['tour_request'] },
  question: {
    label: 'Question / info request',
    formTypes: [
      'contact', 'contact_request', 'documents_request', 'history_request', 'cma_request',
      'prequalification_request', 'hoa_request', 'financing_request', 'insurance_request',
      'pricing_request', 'assumable_loan_request', 'club_document_unlock',
    ],
  },
  home_value: { label: 'Home value', formTypes: ['estimate'] },
  alerts: { label: 'Alerts sign-up', formTypes: ['notification'] },
  offer: { label: 'Offer', formTypes: ['offer', 'offer_request'] },
}

/** The form group a site formType belongs to (unknown types count as a question). */
export function formGroupOf(formType: string | undefined): string {
  for (const [group, def] of Object.entries(FORM_GROUPS)) {
    if (formType && def.formTypes.includes(formType)) return group
  }
  return 'question'
}

/** "/Weston/Pool-Homes/?x=1#y" -> "/weston/pool-homes". Null when not a site path. */
export function normalizePagePath(raw: string | undefined | null): string | null {
  if (!raw) return null
  let value = raw.trim()
  if (!value) return null
  if (/^https?:\/\//i.test(value)) {
    try {
      value = new URL(value).pathname
    } catch {
      return null
    }
  }
  value = value.split(/[?#]/)[0] ?? ''
  if (!value.startsWith('/') || /[\u0000-\u001F\u007F]/.test(value)) return null
  try {
    value = decodeURIComponent(value)
  } catch {
    // keep as typed
  }
  value = value.toLowerCase().replace(/\/{2,}/g, '/').replace(/\/+$/, '')
  return value || '/'
}

function isAtOrUnder(path: string, base: string): boolean {
  return path === base || path.startsWith(`${base}/`)
}

/** True when a lead submitted on `path` is on the rule's page(s). */
export function ruleMatchesPath(rule: Pick<PageTagRule, 'kind' | 'key'>, path: string): boolean {
  const key = rule.key.toLowerCase()
  const segments = path.split('/').filter(Boolean)
  switch (rule.kind) {
    case 'city':
      // The city page and everything under it (niches, ZIPs, neighborhoods).
      return segments[0] === key
    case 'niche':
      // /{niche} and /{city}/{niche} (plus any price/beds pages under it).
      return segments[0] === key || segments[1] === key
    case 'neighborhood':
      return isAtOrUnder(path, `/${key}`)
    case 'shul':
      return path === `/homes-near-${key}` || path === `/walk-to-shul/${key}`
    case 'path': {
      const base = normalizePagePath(key)
      return base !== null && base !== '/' && isAtOrUnder(path, base)
    }
    default:
      return false
  }
}

function ruleMatchesForm(rule: Pick<PageTagRule, 'forms'>, formType: string | undefined): boolean {
  return !rule.forms?.length || rule.forms.includes(formGroupOf(formType))
}

/** Most specific page first, then form-specific rules before every-form rules. */
const KIND_RANK: Record<LeadTagRuleKind, number> = { path: 0, shul: 1, neighborhood: 2, niche: 3, city: 4 }

export interface PageLeadMatch {
  tags: string[]
  /** Agent from the most specific matching rule that names one. */
  assignedUserId?: string
  ruleIds: string[]
}

/** Tags (de-duplicated, case-insensitive) and agent from every rule matching the page and form. */
export function matchRules(
  rules: PageTagRule[],
  rawPath: string | undefined | null,
  formType?: string,
): PageLeadMatch {
  const path = normalizePagePath(rawPath)
  if (!path) return { tags: [], ruleIds: [] }
  const matched = rules.filter((r) => ruleMatchesPath(r, path) && ruleMatchesForm(r, formType))
  const out = new Map<string, string>()
  for (const rule of matched) {
    for (const tag of rule.tags) {
      const clean = tag.trim()
      if (clean && !out.has(clean.toLowerCase())) out.set(clean.toLowerCase(), clean)
    }
  }
  const agentRule = matched
    .filter((r) => r.assignedUserId)
    .sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || (b.forms?.length ? 1 : 0) - (a.forms?.length ? 1 : 0))[0]
  return {
    tags: Array.from(out.values()),
    ...(agentRule?.assignedUserId ? { assignedUserId: agentRule.assignedUserId } : {}),
    ruleIds: matched.map((r) => r.id).filter((id): id is string => Boolean(id)),
  }
}

/** Tags only, every form (kept for callers and tests that only need tags). */
export function tagsForPath(rules: PageTagRule[], rawPath: string | undefined | null): string[] {
  return matchRules(rules, rawPath).tags
}

/** Trim, drop blanks/duplicates, cap length and count. */
export function cleanTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out = new Map<string, string>()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const tag = item.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, MAX_TAG_LENGTH).trim()
    if (tag && !out.has(tag.toLowerCase())) out.set(tag.toLowerCase(), tag)
    if (out.size >= MAX_TAGS_PER_RULE) break
  }
  return Array.from(out.values())
}

/** Paid-ad leads get "Ad: <campaign>" (Google/Meta click id, or a paid utm_medium). */
const PAID_MEDIUMS = new Set(['cpc', 'ppc', 'paid', 'paidsearch', 'paid_search', 'paid-search', 'paidsocial', 'paid_social', 'paid-social', 'ads', 'ad', 'cpm'])
export const AD_TAG_PREFIX = 'Ad: '

export function adCampaignTag(input: {
  trafficType?: string
  utm?: { medium?: string; campaign?: string }
  gclid?: string
  gbraid?: string
  wbraid?: string
}): string | null {
  const medium = input.utm?.medium?.trim().toLowerCase() ?? ''
  const paid =
    input.trafficType === 'ppc' ||
    Boolean(input.gclid || input.gbraid || input.wbraid) ||
    PAID_MEDIUMS.has(medium)
  if (!paid) return null
  const campaign = (input.utm?.campaign ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[+_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!campaign) return null
  return `${AD_TAG_PREFIX}${campaign}`.slice(0, MAX_TAG_LENGTH).trim()
}

const CACHE_MS = 60_000
let cache: { at: number; rules: PageTagRule[] } | null = null

export function clearPageTagCache(): void {
  cache = null
}

async function loadRules(): Promise<PageTagRule[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.rules
  const docs = await LeadTagRuleModel.find({}, { kind: 1, key: 1, tags: 1, forms: 1, assignedUserId: 1 }).lean()
  const rules = docs.map((d) => ({
    id: String(d._id),
    kind: d.kind,
    key: d.key,
    tags: d.tags || [],
    forms: d.forms || [],
    ...(d.assignedUserId ? { assignedUserId: d.assignedUserId } : {}),
  }))
  cache = { at: Date.now(), rules }
  return rules
}

/** Page tags + agent for a lead. Never throws: a lookup failure just means nothing extra. */
export async function pageLeadMatch(
  rawPath: string | undefined | null,
  formType?: string,
): Promise<PageLeadMatch> {
  if (!normalizePagePath(rawPath)) return { tags: [], ruleIds: [] }
  try {
    return matchRules(await loadRules(), rawPath, formType)
  } catch (err) {
    console.error('[PageLeadTags] lookup failed:', err)
    return { tags: [], ruleIds: [] }
  }
}

/** Log one form sent per matched rule (admin "forms, last 30 days"). Fire-and-forget. */
export function recordRuleHits(ruleIds: string[]): void {
  if (!ruleIds.length) return
  const at = new Date()
  void LeadTagHitModel.insertMany(ruleIds.map((ruleId) => ({ ruleId, at }))).catch((err) =>
    console.error('[PageLeadTags] hit log failed:', err),
  )
}
