/**
 * Import of the old Sierra blog posts (prepared from Sierra's XML backup).
 * Each post keeps its old slug (/blog/{slug}). Upserts by slug, so a re-run
 * updates the imported copy. A post with the same slug that was written on the
 * new site (any other authorEmail) is never touched.
 */
import xssDefault from 'xss'
import type * as XssModule from 'xss'
import { BlogModel } from '../models/Blog.js'

export const IMPORT_AUTHOR_EMAIL = 'import:sierra'

export interface ImportPost {
  slug: string
  title: string
  description: string
  content: string
  featuredImageUrl?: string | null
  tags: string[]
  categories: string[]
  metaTitle?: string | null
  metaDescription?: string | null
  publishedAt: string
  faq: { question: string; answer: string }[]
  authorName: string
}

// xss is CommonJS: at runtime its helpers hang off the default export.
const xssLib = xssDefault as unknown as typeof XssModule

const VIDEO_SRC = /^https:\/\/(www\.)?(youtube\.com|youtube-nocookie\.com|player\.vimeo\.com)\//i

/** Post HTML as the site shows it: no scripts or handlers; video iframes only from YouTube/Vimeo. */
export function cleanPostHtml(html: string): string {
  const whiteList = xssLib.getDefaultWhiteList()
  whiteList['iframe'] = ['src', 'width', 'height', 'frameborder', 'allow', 'allowfullscreen', 'title']
  return xssLib.filterXSS(html, {
    whiteList,
    stripIgnoreTag: true,
    stripIgnoreTagBody: ['script', 'style'],
    onTagAttr(tag, name, value) {
      if (tag === 'iframe' && name === 'src' && !VIDEO_SRC.test(value)) return 'src=""'
      return undefined
    },
  })
}

export async function importSierraPosts(
  posts: ImportPost[],
): Promise<{ created: number; updated: number; skipped: string[] }> {
  let created = 0
  let updated = 0
  const skipped: string[] = []
  for (const p of posts) {
    const existing = await BlogModel.findOne({ slug: p.slug }).select('authorEmail').lean()
    if (existing && existing.authorEmail !== IMPORT_AUTHOR_EMAIL) {
      skipped.push(p.slug)
      continue
    }
    await BlogModel.updateOne(
      { slug: p.slug },
      {
        $set: {
          slug: p.slug,
          title: p.title,
          description: p.description,
          content: cleanPostHtml(p.content),
          featuredImageUrl: p.featuredImageUrl || undefined,
          authorEmail: IMPORT_AUTHOR_EMAIL,
          authorName: p.authorName,
          status: 'published',
          tags: p.tags,
          categories: p.categories,
          metaTitle: p.metaTitle || undefined,
          metaDescription: p.metaDescription || undefined,
          publishedAt: new Date(p.publishedAt),
          faq: p.faq,
        },
      },
      { upsert: true },
    )
    if (existing) updated++
    else created++
  }
  return { created, updated, skipped }
}
