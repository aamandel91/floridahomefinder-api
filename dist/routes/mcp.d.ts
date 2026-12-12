/**
 * MCP over Streamable HTTP — mounted at /api/mcp.
 *
 * Remote MCP clients (Claude.ai, Claude Code, mcp-remote) connect with:
 *   Authorization: Bearer fc_live_...
 *
 * The transport runs in STATELESS mode (sessionIdGenerator: undefined): a
 * fresh server+transport pair per POST, so no session state is kept between
 * requests. This is the recommended shape for a tools-only server and works
 * behind any proxy without sticky sessions.
 */
declare const router: import("express-serve-static-core").Router;
export default router;
//# sourceMappingURL=mcp.d.ts.map