import assert from 'node:assert/strict'
import { test } from 'node:test'
import express from 'express'

import { inboundForm } from './inboundForm.js'

test('inboundForm reads SendGrid multipart fields into req.body', async () => {
  const app = express()
  app.post('/in', inboundForm, (req, res) => res.json(req.body))
  const server = app.listen(0)
  const port = (server.address() as { port: number }).port
  try {
    const form = new FormData()
    form.set('from', 'Buyer <buyer@example.com>')
    form.set('to', 'reply@reply.example.com')
    form.set('subject', 'Re: New homes')
    form.set('text', 'Is it still available?')
    form.set('attachment1', new Blob(['x']), 'a.txt')
    const res = await fetch(`http://127.0.0.1:${port}/in`, { method: 'POST', body: form })
    const body = (await res.json()) as Record<string, string>
    assert.equal(body.from, 'Buyer <buyer@example.com>')
    assert.equal(body.subject, 'Re: New homes')
    assert.equal(body.text, 'Is it still available?')
  } finally {
    server.close()
  }
})
