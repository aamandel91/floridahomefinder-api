import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
})
process.env['JWT_PRIVATE_KEY'] = privateKey
process.env['JWT_PUBLIC_KEY'] = publicKey
const { rebuildWebPages } = await import('./webPageRebuild.js')

test('without WEB_URL nothing is sent', async () => {
  delete process.env['WEB_URL']
  assert.equal(await rebuildWebPages(['/parkland/heron-bay']), null)
})

test('asks the website to rebuild the pages, with an admin token and the firewall header', async () => {
  const seen: Array<{ url?: string; auth?: string; bypass?: string; paths: string[] }> = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const paths = JSON.parse(body).paths as string[]
      seen.push({ url: req.url, auth: req.headers.authorization, bypass: req.headers['x-fhf-health'] as string, paths })
      res.end(JSON.stringify({ revalidated: paths.length }))
    })
  })
  await new Promise<void>((r) => server.listen(0, r))
  process.env['WEB_URL'] = `http://127.0.0.1:${(server.address() as { port: number }).port}/`
  process.env['WEB_FIREWALL_BYPASS'] = 'let-me-in'
  try {
    const paths = Array.from({ length: 250 }, (_, i) => `/parkland/page-${i}`)
    assert.equal(await rebuildWebPages([...paths, '/parkland/page-0']), 250)
    assert.equal(seen.length, 2, '200 paths per call')
    assert.equal(seen[0]!.url, '/api/admin/neighborhood-pages/revalidate')
    assert.equal(seen[0]!.bypass, 'let-me-in')
    const payload = jwt.verify(seen[0]!.auth!.replace('Bearer ', ''), publicKey, { algorithms: ['RS256'] }) as jwt.JwtPayload
    assert.equal(payload['role'], 3)
    assert.ok(payload.exp! - payload.iat! <= 120)
  } finally {
    server.close()
  }
})

test('a website error is not an error for the caller', async () => {
  const server = http.createServer((_req, res) => {
    res.statusCode = 429
    res.end('checkpoint')
  })
  await new Promise<void>((r) => server.listen(0, r))
  process.env['WEB_URL'] = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  try {
    assert.equal(await rebuildWebPages(['/parkland/heron-bay']), null)
  } finally {
    server.close()
  }
})
