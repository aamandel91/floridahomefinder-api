import joi from 'joi'
import {
  SITE_PAGE_SECTIONS,
  SITE_PAGE_WIDGETS,
  type SitePageContent,
} from '../config/sitePages/index.js'

export interface SitePage extends SitePageContent {
  /** True when the path is one of the built-in pages in config/sitePages. */
  builtIn: boolean
  /** True when an admin has saved this page (built-in pages only differ from code then). */
  customized: boolean
}

/**
 * "/Mortgage/FHA-Loans/" -> "mortgage/fha-loans". Null unless it is a section
 * hub ("mortgage") or one page under a section the website serves.
 */
export function normalizeSitePagePath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const path = raw.trim().toLowerCase().replace(/^\/+|\/+$/g, '')
  if (!/^[a-z0-9-]+(\/[a-z0-9-]+)?$/.test(path)) return null
  const section = path.split('/')[0]
  return (SITE_PAGE_SECTIONS as readonly string[]).includes(section) ? path : null
}

const inputSchema = joi.object({
  path: joi.string().required(),
  title: joi.string().trim().min(3).max(140).required(),
  metaTitle: joi.string().trim().allow('').max(140).default(''),
  metaDescription: joi.string().trim().allow('').max(320).default(''),
  summary: joi.string().trim().allow('').max(300).default(''),
  widget: joi.string().valid(...SITE_PAGE_WIDGETS).default('none'),
  order: joi.number().integer().min(0).max(10_000).default(100),
  markdown: joi.string().allow('').max(200_000).default(''),
  published: joi.boolean().default(true),
})

export type ParsedSitePage = { ok: true; page: SitePageContent } | { ok: false; message: string }

export function parseSitePageInput(body: unknown): ParsedSitePage {
  const { error, value } = inputSchema.validate(body ?? {}, { stripUnknown: true })
  if (error) return { ok: false, message: error.message }
  const path = normalizeSitePagePath(value.path)
  if (!path) {
    return {
      ok: false,
      message: `The web address must be /${SITE_PAGE_SECTIONS.join(' or /')} or one page under it, using lowercase letters, numbers and dashes, like /mortgage/jumbo-loans-florida.`,
    }
  }
  return { ok: true, page: { ...value, path } }
}

type SavedSitePage = Omit<SitePageContent, never>

/** Built-in pages in code order, each replaced by its saved version, then admin-added pages by path. */
export function mergeSitePages(defaults: SitePageContent[], saved: SavedSitePage[]): SitePage[] {
  const savedByPath = new Map(saved.map((p) => [p.path, p]))
  const merged: SitePage[] = defaults.map((def) => {
    const doc = savedByPath.get(def.path)
    return doc ? { ...pick(doc), builtIn: true, customized: true } : { ...def, builtIn: true, customized: false }
  })
  const builtInPaths = new Set(defaults.map((d) => d.path))
  const added = saved
    .filter((p) => !builtInPaths.has(p.path))
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((p) => ({ ...pick(p), builtIn: false, customized: true }))
  return [...merged, ...added]
}

function pick(p: SavedSitePage): SitePageContent {
  return {
    path: p.path,
    title: p.title,
    metaTitle: p.metaTitle ?? '',
    metaDescription: p.metaDescription ?? '',
    summary: p.summary ?? '',
    widget: p.widget ?? 'none',
    order: p.order ?? 100,
    markdown: p.markdown ?? '',
    published: p.published !== false,
  }
}

/** Published pages in one section (not its hub), in list order, without their text. */
export function sectionPages(pages: SitePage[], section: string) {
  return pages
    .filter((p) => p.published && p.path.startsWith(`${section}/`))
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
    .map(({ path, title, summary, widget, order }) => ({ path, title, summary, widget, order }))
}
