/**
 * Stdio transport guard — MUST be the first import of the stdio entrypoint.
 *
 * Over stdio, stdout is the JSON-RPC channel: any stray console.log (e.g. the
 * "[DB] Connected" line in providers/db.ts) corrupts the protocol. Redirect
 * all console methods to stderr before any other module is evaluated.
 */
console.log = (...args: unknown[]) => console.error(...args)
console.info = (...args: unknown[]) => console.error(...args)
console.warn = (...args: unknown[]) => console.error(...args)
console.debug = (...args: unknown[]) => console.error(...args)
// Read by services/instances.ts: its shared pino logger then writes to stderr.
process.env['MCP_STDIO'] = '1'

export {}
