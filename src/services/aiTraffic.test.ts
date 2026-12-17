import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isAiAssistant } from './aiTraffic.js'

test('AI assistant hosts and utm sources', () => {
  for (const v of ['chatgpt.com', 'www.perplexity.ai', 'gemini.google.com', 'copilot.microsoft.com', 'claude.ai', 'ChatGPT', 'chat.openai.com']) {
    assert.equal(isAiAssistant(v), true, v)
  }
  for (const v of ['google.com', 'www.google.com', 'bing.com', 'facebook.com', 'notchatgpt.com.evil.net', '', undefined]) {
    assert.equal(isAiAssistant(v), false, String(v))
  }
})
