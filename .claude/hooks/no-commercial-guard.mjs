#!/usr/bin/env node
// PreToolUse hook: before Claude edits a file that holds the "no commercial
// listings" rule, ask the person first (CLAUDE.md, "Protected: no commercial
// listings"). Andy locked this on 2026-12-16.
const PROTECTED = [
  /^src\/config\/excludedPropertyTypes(\.test)?\.ts$/,
  /^\.github\/workflows\/no-commercial\.yml$/,
]

let raw = ''
process.stdin.on('data', (chunk) => (raw += chunk))
process.stdin.on('end', () => {
  let file = ''
  try {
    const input = JSON.parse(raw)
    file = input.tool_input?.file_path || input.tool_input?.notebook_path || ''
  } catch {
    process.exit(0)
  }
  const root = (process.env.CLAUDE_PROJECT_DIR || process.cwd()).replace(/\/$/, '') + '/'
  const rel = file.startsWith(root) ? file.slice(root.length) : file
  if (!PROTECTED.some((re) => re.test(rel))) process.exit(0)
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'ask',
        permissionDecisionReason:
          `${rel} holds the no-commercial-listings rule (CLAUDE.md, "Protected: no commercial listings"). ` +
          'Andy must explicitly approve letting any commercial listing back on the site. ' +
          'After editing: node --import tsx/esm --test src/config/excludedPropertyTypes.test.ts.',
      },
    })
  )
})
