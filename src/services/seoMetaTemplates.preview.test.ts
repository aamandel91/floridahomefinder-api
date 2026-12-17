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

test('[ ] parts drop when a token inside has no value (Andy, 2026-12-17: live stats in Google)', () => {
  const service = new SeoMetaTemplatesService({} as never)
  const t = service.getDefault('mls_neighborhood')!
  const full = service.resolveTemplate(t.description_template, {
    COUNT: '12', NEIGHBORHOOD: 'Sandalfoot Cove', CITY: 'Boca Raton', STATE: 'FL',
    SOLD_COUNT: '52', MEDIAN_SOLD_PRICE: '$499,750', PRICE_PER_SQFT: '$298', DAYS_ON_MARKET: '20',
  })
  assert.equal(
    full,
    '12 homes for sale in Sandalfoot Cove, Boca Raton, FL. 52 sold in the past year, median $499,750 ($298/sq ft), 20 days on market. See schools and recent sales.',
  )
  const noSales = service.resolveTemplate(t.description_template, {
    COUNT: '3', NEIGHBORHOOD: 'Boca Chase', CITY: 'Boca Raton', STATE: 'FL', SOLD_COUNT: '', MEDIAN_SOLD_PRICE: '',
  })
  assert.equal(noSales, '3 homes for sale in Boca Chase, Boca Raton, FL. See schools and recent sales.')
  const title = service.resolveTemplate(t.title_template, {
    COUNT: '12', NEIGHBORHOOD: 'Sandalfoot Cove', CITY: 'Boca Raton', MONTH_YEAR: 'December 2026',
  })
  assert.equal(title, '12 Sandalfoot Cove Homes for Sale, Boca Raton FL')
})

test('saved rows holding the old city/ZIP description read as the new stats one', async () => {
  const { SeoMetaTemplateModel } = await import('../models/SeoMetaTemplate.js')
  const original = SeoMetaTemplateModel.findOne
  ;(SeoMetaTemplateModel as any).findOne = () => ({
    lean: async () => ({
      _id: 'x',
      pageType: 'city',
      titleTemplate: '{COUNT} Homes for Sale in {CITY}, {STATE} ({YEAR})',
      descriptionTemplate: 'There are currently {COUNT} homes for sale in {CITY}, {STATE_FULL}. Every MLS listing, updated every 15 minutes.',
      enabled: true,
    }),
  })
  try {
    const row = await new SeoMetaTemplatesService({} as never).getByPageType('city')
    assert.equal(row?.description_template, new SeoMetaTemplatesService({} as never).getDefault('city')?.description_template)
  } finally {
    ;(SeoMetaTemplateModel as any).findOne = original
  }
})

test('city description shows 12-month sold stats, and reads cleanly without them', () => {
  const service = new SeoMetaTemplatesService({} as never)
  const t = service.getDefault('city')!
  const ctx = { COUNT: '1,234', CITY: 'Boca Raton', STATE: 'FL', MEDIAN_PRICE: '$725,000', MEDIAN_SOLD_PRICE: '$640,000', DAYS_ON_MARKET: '41' }
  const full = service.resolveTemplate(t.description_template, ctx)
  assert.equal(full, '1,234 homes for sale in Boca Raton, FL, median list price $725,000. Past year: median sale $640,000, 41 days on market. Updated every 15 minutes.')
  assert.ok(full.length <= 170, `${full.length} chars`)
  const bare = service.resolveTemplate(t.description_template, { COUNT: '1,234', CITY: 'Boca Raton', STATE: 'FL', MEDIAN_PRICE: '', MEDIAN_SOLD_PRICE: '', DAYS_ON_MARKET: '' })
  assert.equal(bare, '1,234 homes for sale in Boca Raton, FL. Updated every 15 minutes.')
})

test('built-in titles fit Google (60 chars) and descriptions stay near 160 with sample data (Andy, 2026-12-17)', async () => {
  const service = new SeoMetaTemplatesService({} as never)
  for (const pageType of ['city', 'zipcode', 'city_subtype', 'mls_neighborhood', 'condo_building'] as const) {
    const t = service.getDefault(pageType)!
    const ctx = await service.getSampleContextForPageType(pageType)
    const title = service.resolveTemplate(t.title_template, ctx)
    const description = service.resolveTemplate(t.description_template, ctx)
    assert.ok(title.length <= 60, `${pageType} title ${title.length}: ${title}`)
    assert.ok(description.length <= 165, `${pageType} description ${description.length}: ${description}`)
  }
})
