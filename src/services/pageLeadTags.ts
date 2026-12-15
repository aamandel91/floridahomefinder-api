import { LeadTagRuleModel, type LeadTagRuleKind } from '../models/LeadTagRule.js'

/**
 * Per-page lead tags (AgentLoft-style "Lead Tags"). An admin sets tags for a
 * city, niche, neighborhood page, Walk to Shul page or any web address; every
 * lead submitted on a matching page gets those tags in SureSend, on top of
 * the tags the site already sends.
 */

export interface PageTagRule {
  kind: LeadTagRuleKind
  key: string
  tags: string[]
}

export const MAX_TAGS_PER_RULE = 10
export const MAX_TAG_LENGTH = 60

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

/** True when a lead submitted on `path` should get the rule's tags. */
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

/** Tags from every rule that matches the page, de-duplicated (case-insensitive). */
export function tagsForPath(rules: PageTagRule[], rawPath: string | undefined | null): string[] {
  const path = normalizePagePath(rawPath)
  if (!path) return []
  const out = new Map<string, string>()
  for (const rule of rules) {
    if (!ruleMatchesPath(rule, path)) continue
    for (const tag of rule.tags) {
      const clean = tag.trim()
      if (clean && !out.has(clean.toLowerCase())) out.set(clean.toLowerCase(), clean)
    }
  }
  return Array.from(out.values())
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

const CACHE_MS = 60_000
let cache: { at: number; rules: PageTagRule[] } | null = null

export function clearPageTagCache(): void {
  cache = null
}

async function loadRules(): Promise<PageTagRule[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.rules
  const docs = await LeadTagRuleModel.find({}, { kind: 1, key: 1, tags: 1 }).lean()
  const rules = docs.map((d) => ({ kind: d.kind, key: d.key, tags: d.tags || [] }))
  cache = { at: Date.now(), rules }
  return rules
}

/** Page tags for a lead. Never throws: a lookup failure just means no page tags. */
export async function pageLeadTags(rawPath: string | undefined | null): Promise<string[]> {
  if (!normalizePagePath(rawPath)) return []
  try {
    return tagsForPath(await loadRules(), rawPath)
  } catch (err) {
    console.error('[PageLeadTags] lookup failed:', err)
    return []
  }
}
