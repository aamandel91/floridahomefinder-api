import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Request, Response } from 'express'

// config.ts asserts these exist at import time.
process.env['MAPBOX_ACCESS_TOKEN'] ||= 'test'
process.env['REPLIERS_API_KEY'] ||= 'test'
process.env['JWT_PRIVATE_KEY'] ||= 'test'
process.env['JWT_PUBLIC_KEY'] ||= 'test'
const { default: config } = await import('../config.js')
const { repliersContextMiddleware, repliersHeaders, runAsBackground } = await import('./repliersContext.js')

function headersFor(path: string, headers: Record<string, string>): Record<string, string> {
  const req = { path, headers } as unknown as Request
  let out: Record<string, string> = {}
  repliersContextMiddleware(req, {} as Response, () => {
    out = repliersHeaders()
  })
  return out
}

config.repliers.proxy_xff = true
config.repliers.api_key = 'visitor-key'
config.repliers.jobs_api_key = 'jobs-key'
config.xff.ssr_token = 'ssr-secret'
process.env['SITE_INTERNAL_TOKEN'] = 'site-secret'

test('browser call forwards the Cloudflare client IP on the visitor key', () => {
  const h = headersFor('/api/listings/search', {
    origin: 'https://www.floridahomefinder.com',
    'cf-connecting-ip': '203.0.113.9',
    'x-forwarded-for': '1.1.1.1, 203.0.113.9, 10.0.0.1',
  })
  assert.deepEqual(h, { 'REPLIERS-API-KEY': 'visitor-key', 'x-repliers-forwarded-for': '203.0.113.9' })
})

test('website server proxy with the SSR token forwards the leftmost XFF entry', () => {
  const h = headersFor('/api/listings/search', {
    'x-forwarded-for-token': 'ssr-secret',
    'x-forwarded-for': '198.51.100.7, 44.1.2.3',
    'cf-connecting-ip': '44.1.2.3',
  })
  assert.equal(h['x-repliers-forwarded-for'], '198.51.100.7')
})

test('server-side fetches with no Origin (Vercel functions) are not a visitor', () => {
  const h = headersFor('/api/listings/search', { 'cf-connecting-ip': '44.203.229.176' })
  assert.deepEqual(h, { 'REPLIERS-API-KEY': 'jobs-key' })
})

test('page builds (site token, no SSR token) use the jobs key with no IP', () => {
  const h = headersFor('/api/listings/search', { 'x-site-token': 'site-secret', 'cf-connecting-ip': '44.1.2.3' })
  assert.deepEqual(h, { 'REPLIERS-API-KEY': 'jobs-key' })
})

test('cron routes use the jobs key', () => {
  const h = headersFor('/api/cron/city-page-data-sync', { 'cf-connecting-ip': '44.1.2.3' })
  assert.deepEqual(h, { 'REPLIERS-API-KEY': 'jobs-key' })
})

test('code outside a request (in-process crons, scripts) uses the jobs key', () => {
  assert.deepEqual(repliersHeaders(), { 'REPLIERS-API-KEY': 'jobs-key' })
})

test('no jobs key set: background work falls back to the main key', () => {
  config.repliers.jobs_api_key = ''
  assert.deepEqual(repliersHeaders(), { 'REPLIERS-API-KEY': 'visitor-key' })
  config.repliers.jobs_api_key = 'jobs-key'
})

test('runAsBackground drops the visitor IP and uses the jobs key inside a visitor request', async () => {
  const req = {
    path: '/api/listings/sitemap',
    headers: { origin: 'https://www.floridahomefinder.com', 'cf-connecting-ip': '203.0.113.9' },
  } as unknown as Request
  let inside: Record<string, string> = {}
  let outside: Record<string, string> = {}
  await new Promise<void>((resolve) => {
    repliersContextMiddleware(req, {} as Response, () => {
      outside = repliersHeaders()
      void runAsBackground(async () => {
        inside = repliersHeaders()
      }).then(resolve)
    })
  })
  assert.equal(outside['x-repliers-forwarded-for'], '203.0.113.9')
  assert.deepEqual(inside, { 'REPLIERS-API-KEY': 'jobs-key' })
})
