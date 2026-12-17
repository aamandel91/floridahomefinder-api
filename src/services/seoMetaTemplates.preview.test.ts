import '../mcp/testEnv.js'
import assert from 'node:assert/strict'
import test from 'node:test'

import { SEO_PAGE_TYPES } from '../types/seoMetaTemplates.js'
import { SeoMetaTemplatesService } from './seoMetaTemplates.js'

test('admin preview fills every token a real page fills, so no {YEAR} or {BRAND} shows', async () => {
  const service = new SeoMetaTemplatesService({} as never)
  for (const pageType of SEO_PAGE_TYPES) {
    const t = service.getDefault(pageType)
    if (!t) continue
    const ctx = await service.getSampleContextForPageType(pageType)
    const title = service.resolveTemplate(t.title_template, ctx)
    const description = service.resolveTemplate(t.description_template, ctx)
    assert.doesNotMatch(title, /\{[A-Z_]+\}/, `${pageType} title: ${title}`)
    assert.doesNotMatch(description, /\{[A-Z_]+\}/, `${pageType} description: ${description}`)
  }
})

test('Google title defaults carry no brand (Andy, 2026-12-17)', () => {
  const service = new SeoMetaTemplatesService({} as never)
  for (const pageType of SEO_PAGE_TYPES) {
    assert.doesNotMatch(service.getDefault(pageType)?.title_template ?? '', /\{BRAND\}/, pageType)
  }
})
