/**
 * Admin-only writes must refuse requests without an admin JWT.
 *
 * Run: npm test (or node --import tsx/esm --test src/routes/adminWrites.auth.test.ts)
 */
// First import: sets the env that config asserts on, before any router loads.
import './adminWrites.auth.env.js'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { after, before, describe, it } from 'node:test'
import express from 'express'
import jwt from 'jsonwebtoken'

import { UserRole } from '../constants.js'

import publicSettingsRouter from './publicSettings.js'
import citiesAdminRouter from './citiesAdmin.js'
import cityPagesAdminRouter from './cityPagesAdmin.js'
import clubsRouter from './clubs.js'
import contentPagesRouter from './contentPages.js'
import navigationRouter from './navigation.js'
import aiContentRouter from './aiContent.js'
import seoMetaTemplatesRouter from './seoMetaTemplates.js'
import nichesRouter from './niches.js'
import ppcFeedsRouter from './ppcFeeds.js'
import organizationRouter from './organization.js'
import agentRouter from './agent.js'
import analyticsRouter from './analytics.js'
import adminRouter from './admin.js'
import adminToolsRouter from './adminTools.js'
import schoolZonesRouter from './schoolZones.js'
import neighborhoodPagesRouter from './neighborhoodPages.js'
import areaPagesAdminRouter from './areaPagesAdmin.js'
import { requireAdminApi } from '../middleware/auth.js'

const WRITES: Array<[string, string]> = [
  ['PATCH', '/public-settings/ctas'],
  ['POST', '/public-settings/upload-logo'],
  ['PATCH', '/public-settings/link-settings'],
  ['PUT', '/public-settings/custom-link-sections'],
  ['POST', '/cities-admin'],
  ['PUT', '/cities-admin/abc'],
  ['DELETE', '/cities-admin/abc'],
  ['POST', '/cities-admin/repliers/polygon'],
  ['GET', '/city-pages-admin'],
  ['GET', '/city-pages-admin/candidates'],
  ['POST', '/city-pages-admin'],
  ['GET', '/city-pages-admin/boca-raton'],
  ['PUT', '/city-pages-admin/boca-raton'],
  ['DELETE', '/city-pages-admin/boca-raton'],
  ['POST', '/clubs'],
  ['PUT', '/clubs/abc'],
  ['DELETE', '/clubs/abc'],
  ['POST', '/clubs/preview-listings'],
  ['POST', '/content-pages'],
  ['PATCH', '/content-pages/abc'],
  ['DELETE', '/content-pages/abc'],
  ['POST', '/navigation'],
  ['POST', '/navigation/reorder'],
  ['DELETE', '/navigation/abc'],
  ['POST', '/ai-content/blog'],
  ['POST', '/ai-content/seo-guide'],
  ['POST', '/seo-meta-templates'],
  ['DELETE', '/seo-meta-templates/city'],
  ['PUT', '/niches/boat-docks'],
  ['DELETE', '/niches/boat-docks'],
  ['POST', '/ppc-feeds/entries'],
  ['DELETE', '/ppc-feeds/entries'],
  ['PATCH', '/organization/abc'],
  ['GET', '/organization/abc/members'],
  ['POST', '/organization/abc/members'],
  ['PATCH', '/organization/abc/members/a@b.com'],
  ['DELETE', '/organization/abc/members/a@b.com'],
  ['POST', '/organization/abc/invitations'],
  ['GET', '/analytics/dashboard'],
  ['PUT', '/public-settings/site-navigation'],
  ['PUT', '/public-settings/site-config/admin'],
  ['GET', '/public-settings/site-config/admin'],
  ['PUT', '/public-settings/email-schedules'],
  ['PUT', '/public-settings/synagogues'],
  ['GET', '/admin/users'],
  ['POST', '/admin/users'],
  ['PATCH', '/admin/users/abc'],
  ['DELETE', '/admin/users/abc'],
  ['GET', '/admin/jobs'],
  ['GET', '/admin/jobs/listings-sync/runs'],
  ['POST', '/admin/jobs/listings-sync/run'],
  ['GET', '/admin/lead-activity'],
  ['GET', '/admin/lead-activity/abc'],
  ['GET', '/admin/reverse-prospecting'],
  ['GET', '/school-zones/admin'],
  ['PUT', '/school-zones/admin/abc'],
  ['POST', '/school-zones/admin/merge'],
  ['POST', '/school-zones/admin/sync'],
  ['GET', '/area-pages-admin/zip'],
  ['PUT', '/area-pages-admin/school/parkland/abc'],
  ['POST', '/neighborhood-pages/admin/drawn'],
  ['PUT', '/neighborhood-pages/admin/0123456789abcdef01234567'],
]

/** Need a signed-in agent (or a signed client link): 401 otherwise, never a 500. */
const AGENT_ONLY: Array<[string, string]> = [
  ['POST', '/agent/client'],
  ['GET', '/agent/client'],
  ['PATCH', '/agent/client/123'],
  ['POST', '/agent/estimate/123'],
  ['POST', '/agent/messages/123'],
  ['POST', '/agent/boss/people'],
]

let server: Server
let base = ''

before(async () => {
  const app = express()
  app.use(express.json())
  app.use('/public-settings', publicSettingsRouter)
  app.use('/cities-admin', citiesAdminRouter)
  app.use('/city-pages-admin', requireAdminApi, cityPagesAdminRouter)
  app.use('/clubs', clubsRouter)
  app.use('/content-pages', contentPagesRouter)
  app.use('/navigation', navigationRouter)
  app.use('/ai-content', aiContentRouter)
  app.use('/seo-meta-templates', seoMetaTemplatesRouter)
  app.use('/niches', nichesRouter)
  app.use('/ppc-feeds', ppcFeedsRouter)
  app.use('/organization', organizationRouter)
  app.use('/agent', agentRouter)
  app.use('/analytics', analyticsRouter)
  app.use('/admin', requireAdminApi, adminRouter)
  app.use('/admin', requireAdminApi, adminToolsRouter)
  app.use('/school-zones', schoolZonesRouter)
  app.use('/area-pages-admin', requireAdminApi, areaPagesAdminRouter)
  app.use('/neighborhood-pages', neighborhoodPagesRouter)
  server = createServer(app)
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const addr = server.address()
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`
})

after(() => {
  server.close()
})

describe('admin-only writes', () => {
  for (const [method, path] of WRITES) {
    it(`${method} ${path} → 401 without a token`, async () => {
      const res = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : '{}',
      })
      assert.equal(res.status, 401)
    })

    it(`${method} ${path} → 403 for a signed-in non-admin`, async () => {
      const token = jwt.sign({ sub: '1', role: UserRole.User }, process.env['JWT_PRIVATE_KEY']!, {
        algorithm: 'RS256',
      })
      const res = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: method === 'GET' ? undefined : '{}',
      })
      assert.equal(res.status, 403)
    })

    it(`${method} ${path} → 401 with a bad token`, async () => {
      const res = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer not-a-jwt' },
        body: method === 'GET' ? undefined : '{}',
      })
      assert.equal(res.status, 401)
    })
  }
})

describe('agent portal routes', () => {
  for (const [method, path] of AGENT_ONLY) {
    it(`${method} ${path} → 401 without a token`, async () => {
      const res = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : '{}',
      })
      assert.equal(res.status, 401)
    })

    it(`${method} ${path} → 401 for a signed-in site user`, async () => {
      const token = jwt.sign({ sub: '1', role: UserRole.User }, process.env['JWT_PRIVATE_KEY']!, {
        algorithm: 'RS256',
      })
      const res = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: method === 'GET' ? undefined : '{}',
      })
      assert.equal(res.status, 401)
    })
  }
})

describe('niche validation', () => {
  const adminToken = () =>
    jwt.sign({ sub: '1', role: UserRole.Admin }, process.env['JWT_PRIVATE_KEY']!, { algorithm: 'RS256' })
  const put = (slug: string, body: unknown) =>
    fetch(`${base}/niches/${slug}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken()}` },
      body: JSON.stringify(body),
    })

  it('refuses a filter the listing search would reject', async () => {
    const res = await put('boat-docks', { label: 'Boat Docks', filterType: 'residential', params: { 'raw.NotAField': 'x' } })
    assert.equal(res.status, 400)
  })
  it('refuses a bad value for a known MLS flag', async () => {
    const res = await put('seniors', { label: '55+', filterType: 'residential', params: { 'raw.SeniorCommunityYN': 'yes' } })
    assert.equal(res.status, 400)
  })
  it('refuses URL names that clash with ZIP or school pages', async () => {
    for (const slug of ['33431', 'schools', 'Pool_Homes']) {
      const res = await put(slug, { label: 'x', filterType: 'residential' })
      assert.equal(res.status, 400, slug)
    }
  })
})

describe('organization invitation accept', () => {
  it('POST /organization/invitations/tok/accept → 401 without a token', async () => {
    const res = await fetch(base + '/organization/invitations/tok/accept', { method: 'POST' })
    assert.equal(res.status, 401)
  })
})

describe('site navigation validation', async () => {
  const { validateSiteNavigation } = await import('./publicSettings.js')
  it('accepts menus with links and headings', () => {
    const r = validateSiteNavigation({
      menus: [{ label: ' Search ', items: [{ label: 'Homes', href: '/search' }, { label: 'By city', href: '', heading: true }, { label: 'Broward', href: '/broward-county', heading: true }] }],
    })
    assert.deepEqual(r, {
      menus: [{ label: 'Search', items: [{ label: 'Homes', href: '/search' }, { label: 'By city', href: '', heading: true }, { label: 'Broward', href: '/broward-county', heading: true }] }],
    })
  })
  it('refuses unsafe or empty input', () => {
    assert.ok('error' in validateSiteNavigation({ menus: [] }))
    assert.ok('error' in validateSiteNavigation({ menus: [{ label: 'A', items: [{ label: 'x', href: 'javascript:alert(1)' }] }] }))
    assert.ok('error' in validateSiteNavigation({ menus: [{ label: 'A', items: [{ label: 'x', href: '//evil.com' }] }] }))
    assert.ok('error' in validateSiteNavigation({ menus: [{ label: '', items: [] }] }))
  })
})

describe('admin user input', async () => {
  const { adminUserInputProblem } = await import('./admin.js')
  it('needs 12+ character passwords and a known role', () => {
    assert.equal(adminUserInputProblem({ email: 'a@b.co', password: 'x'.repeat(12), role: 'admin' }), null)
    assert.ok(adminUserInputProblem({ password: 'short' }))
    assert.ok(adminUserInputProblem({ role: 'superuser' }))
    assert.ok(adminUserInputProblem({ email: 'nope' }))
    assert.equal(adminUserInputProblem({ password: '' }), null)
  })
})
