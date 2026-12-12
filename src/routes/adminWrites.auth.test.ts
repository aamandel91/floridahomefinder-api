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
import clubsRouter from './clubs.js'
import contentPagesRouter from './contentPages.js'
import navigationRouter from './navigation.js'
import aiContentRouter from './aiContent.js'
import seoMetaTemplatesRouter from './seoMetaTemplates.js'
import ppcFeedsRouter from './ppcFeeds.js'
import organizationRouter from './organization.js'
import agentRouter from './agent.js'
import analyticsRouter from './analytics.js'

const WRITES: Array<[string, string]> = [
  ['PATCH', '/public-settings/ctas'],
  ['POST', '/public-settings/upload-logo'],
  ['PATCH', '/public-settings/link-settings'],
  ['PUT', '/public-settings/custom-link-sections'],
  ['POST', '/cities-admin'],
  ['PUT', '/cities-admin/abc'],
  ['DELETE', '/cities-admin/abc'],
  ['POST', '/cities-admin/repliers/polygon'],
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
  ['POST', '/ppc-feeds/entries'],
  ['DELETE', '/ppc-feeds/entries'],
  ['PATCH', '/organization/abc'],
  ['GET', '/organization/abc/members'],
  ['POST', '/organization/abc/members'],
  ['PATCH', '/organization/abc/members/a@b.com'],
  ['DELETE', '/organization/abc/members/a@b.com'],
  ['POST', '/organization/abc/invitations'],
  ['GET', '/analytics/dashboard'],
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
  app.use('/clubs', clubsRouter)
  app.use('/content-pages', contentPagesRouter)
  app.use('/navigation', navigationRouter)
  app.use('/ai-content', aiContentRouter)
  app.use('/seo-meta-templates', seoMetaTemplatesRouter)
  app.use('/ppc-feeds', ppcFeedsRouter)
  app.use('/organization', organizationRouter)
  app.use('/agent', agentRouter)
  app.use('/analytics', analyticsRouter)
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

describe('organization invitation accept', () => {
  it('POST /organization/invitations/tok/accept → 401 without a token', async () => {
    const res = await fetch(base + '/organization/invitations/tok/accept', { method: 'POST' })
    assert.equal(res.status, 401)
  })
})
