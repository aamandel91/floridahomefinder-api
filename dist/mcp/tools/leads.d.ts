import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { McpContext } from '../context.js';
import { type McpAuth } from './helpers.js';
/**
 * Leads are intentionally read-only over MCP: contact data is sensitive and
 * lead mutation flows (assignment, tagging, CRM sync) live in the admin panel.
 */
export declare function registerLeadTools(server: McpServer, _ctx: McpContext, _auth: McpAuth): void;
//# sourceMappingURL=leads.d.ts.map