import { Router } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpServer } from '../mcp/server.js';
import { verifyApiKey, extractBearerToken } from '../mcp/apiKeys.js';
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
const router = Router();
const UNAUTHORIZED = {
    jsonrpc: '2.0',
    error: { code: -32001, message: 'Unauthorized: missing, invalid or revoked MCP API key' },
    id: null,
};
router.post('/', async (req, res) => {
    const key = await verifyApiKey(extractBearerToken(req.headers.authorization));
    if (!key) {
        // RFC 6750 — tells MCP clients a Bearer token is expected here.
        res.setHeader('WWW-Authenticate', 'Bearer realm="mcp"');
        res.status(401).json(UNAUTHORIZED);
        return;
    }
    const server = createMcpServer({ scopes: key.scopes, keyName: key.name });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
        transport.close();
        server.close();
    });
    try {
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
    }
    catch (err) {
        if (!res.headersSent) {
            res.status(500).json({
                jsonrpc: '2.0',
                error: { code: -32603, message: 'Internal server error' },
                id: null,
            });
        }
    }
});
// Stateless servers cannot support SSE streams or session teardown.
router.get('/', (_req, res) => {
    res.status(405).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed: this MCP server is stateless (POST only)' },
        id: null,
    });
});
router.delete('/', (_req, res) => {
    res.status(405).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed: this MCP server is stateless (POST only)' },
        id: null,
    });
});
export default router;
//# sourceMappingURL=mcp.js.map