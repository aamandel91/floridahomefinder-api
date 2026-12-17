#!/usr/bin/env node
// PreToolUse hook: before Claude edits an MLS field mapping file, ask the
// person first (CLAUDE.md, "Protected: MLS field mappings"). Andy locked the
// saved search filters, home types and agent widget choices on 2026-12-17.
const PROTECTED = [
  /^src\/services\/siteSearchFilters(\.test)?\.ts$/,
  /^src\/services\/siteSearchFilters\.parity\.json$/,
  /^src\/services\/mlsCriteria(\.test)?\.ts$/,
  /^src\/config\/(villaSubtype|excludedPropertyStyles)(\.test)?\.ts$/,
  /^src\/services\/scrubber\/mlsExtras\.ts$/,
  /^\.github\/workflows\/mls-field-mappings\.yml$/,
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
          `${rel} is a locked MLS field mapping file (CLAUDE.md, "Protected: MLS field mappings"). ` +
          'Andy must explicitly approve changes to saved search filters, home types or agent widget choices in this conversation. ' +
          'After editing, run the tests in .github/workflows/mls-field-mappings.yml.',
      },
    })
  )
})
