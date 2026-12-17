import './testEnv.js'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { WRITE_SPECS } from './writeSpecs.js'

/**
 * Every MCP tool that writes must go through preview → apply_change, so it must be in WRITE_SPECS.
 * The only exceptions are tools with their own two-step confirm, listed here.
 */
const SELF_CONFIRMING = new Set([
  'crm_change_preview',
  'crm_change_apply',
  'crm_change_cancel',
  'crm_change_undo',
  'set_up_open_house',
])

/** Reads that ask for the write scope as a permission bar only (owner names). */
const WRITE_SCOPE_READS = new Set(['lookup_public_record'])

const TOOLS_DIR = join(import.meta.dirname, 'tools')

/** Tool name → whether its registration block calls assertWrite(. */
function scanTools(): Map<string, boolean> {
  const tools = new Map<string, boolean>()
  for (const file of readdirSync(TOOLS_DIR).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))) {
    const src = readFileSync(join(TOOLS_DIR, file), 'utf8')
    const blocks = src.split(/registerTool\(\s*/).slice(1)
    for (const block of blocks) {
      const name = /^['"`]([a-z0-9_]+)['"`]/.exec(block)?.[1]
      if (!name) continue
      tools.set(name, block.includes('assertWrite('))
    }
  }
  return tools
}

describe('MCP write guard coverage', () => {
  const tools = scanTools()

  it('finds the tools', () => {
    assert.ok(tools.size > 80, `only found ${tools.size} tools`)
  })

  it('every tool that writes is previewed first', () => {
    const missing = [...tools]
      .filter(([name, writes]) => writes && !WRITE_SPECS[name] && !SELF_CONFIRMING.has(name) && !WRITE_SCOPE_READS.has(name))
      .map(([name]) => name)
    assert.deepEqual(missing, [], `Add these write tools to WRITE_SPECS in src/mcp/writeSpecs.ts: ${missing.join(', ')}`)
  })

  it('every WRITE_SPECS entry is a registered write tool', () => {
    const stale = Object.keys(WRITE_SPECS).filter((name) => tools.get(name) !== true)
    assert.deepEqual(stale, [], `WRITE_SPECS names no write tool: ${stale.join(', ')}`)
  })
})
