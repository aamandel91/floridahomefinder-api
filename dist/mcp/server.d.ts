import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ApiKeyScope } from '../models/ApiKey.js';
export interface CreateMcpServerOptions {
    scopes: ApiKeyScope[];
    keyName?: string;
    /** Set true when running over stdio (logger must not write to stdout). */
    logToStderr?: boolean;
}
/**
 * Builds a fresh McpServer for one authenticated connection.
 * A new instance is created per HTTP request (stateless transport) and once
 * per process for stdio.
 */
export declare function createMcpServer(opts: CreateMcpServerOptions): McpServer;
//# sourceMappingURL=server.d.ts.map