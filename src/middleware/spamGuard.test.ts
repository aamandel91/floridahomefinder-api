import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { Request, Response } from 'express'
import { blockSpamCountries, blockedCountries, formVisitorIp } from './spamGuard.js'

function run(headers: Record<string, string>, fakeOk?: Parameters<typeof blockSpamCountries>[0]) {
  const req = { headers, method: 'POST', originalUrl: '/api/contact/contactus', path: '/contactus' } as unknown as Request
  const out: { status?: number; body?: unknown; next: boolean } = { next: false }
  const res = {
    status(code: number) { out.status = code; return this },
    json(body: unknown) { out.body = body; return this },
  } as unknown as Response
  blockSpamCountries(fakeOk)(req, res, () => { out.next = true })
  return out
}

describe('spamGuard', () => {
  it('lets US and missing-country requests through', () => {
    assert.equal(run({ 'cf-ipcountry': 'US' }).next, true)
    assert.equal(run({}).next, true)
  })

  it('answers a blocked country with the fake success', () => {
    const out = run({ 'cf-ipcountry': 'ru' }, (_req, res) => { res.json('OK') })
    assert.equal(out.next, false)
    assert.equal(out.body, 'OK')
  })

  it('answers a blocked country with 403 when there is no fake success', () => {
    const out = run({ 'cf-ipcountry': 'CN' })
    assert.equal(out.status, 403)
  })

  it('reads the country list from the env', () => {
    assert.equal(blockedCountries('none').size, 0)
    assert.deepEqual([...blockedCountries('br, mx')], ['BR', 'MX'])
    assert.equal(blockedCountries('').has('NG'), true)
  })

  it('keys rate limits on the Cloudflare visitor IP', () => {
    const req = { headers: { 'cf-connecting-ip': '203.0.113.9' }, ip: '10.0.0.1' } as unknown as Request
    assert.equal(formVisitorIp(req), '203.0.113.9')
  })
})
