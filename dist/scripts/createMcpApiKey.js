import 'dotenv/config';
import mongoose from 'mongoose';
import config from '../config.js';
import { connectDB } from '../providers/db.js';
import { createApiKey } from '../mcp/apiKeys.js';
import { API_KEY_SCOPES } from '../models/ApiKey.js';
/**
 * Mint an MCP API key.
 *
 *   npm run mcp:create-key -- --name "claude-desktop" [--scopes read,write] [--revoke <id-or-prefix>]
 *
 * The plaintext key is printed ONCE. Store it in the MCP client config.
 */
async function main() {
    const args = process.argv.slice(2);
    const argValue = (flag) => {
        const idx = args.indexOf(flag);
        return idx >= 0 ? args[idx + 1] : undefined;
    };
    await connectDB(config);
    // ── Revoke path ────────────────────────────────────────────────────────────
    const revokeRef = argValue('--revoke');
    if (revokeRef) {
        const { ApiKeyModel } = await import('../models/ApiKey.js');
        const doc = await ApiKeyModel.findOne({
            $or: [
                ...(revokeRef.match(/^[0-9a-fA-F]{24}$/) ? [{ _id: revokeRef }] : []),
                { prefix: revokeRef },
            ],
        });
        if (!doc) {
            console.error(`No API key found for "${revokeRef}"`);
            process.exit(1);
        }
        doc.revokedAt = new Date();
        await doc.save();
        console.log(`Revoked key "${doc.name}" (${doc.prefix}…)`);
        await mongoose.disconnect();
        return;
    }
    // ── Create path ────────────────────────────────────────────────────────────
    const name = argValue('--name');
    if (!name) {
        console.error('Usage: npm run mcp:create-key -- --name "claude-desktop" [--scopes read,write] [--revoke <id-or-prefix>]');
        process.exit(1);
    }
    const scopesRaw = argValue('--scopes');
    const scopes = scopesRaw
        ? scopesRaw.split(',').map((s) => s.trim()).filter((s) => API_KEY_SCOPES.includes(s))
        : ['read', 'write'];
    if (!scopes.length) {
        console.error(`--scopes must be a comma-separated subset of: ${API_KEY_SCOPES.join(', ')}`);
        process.exit(1);
    }
    const { doc, plaintext } = await createApiKey(name, scopes, 'cli:createMcpApiKey');
    const backendDir = process.cwd();
    console.log(`
✅ MCP API key created
   name:    ${doc.name}
   prefix:  ${doc.prefix}…
   scopes:  ${doc.scopes.join(', ')}

   KEY (shown once — copy now):
   ${plaintext}

── Option A: Claude Desktop / Claude Code, local stdio ──────────────────────
Add to ~/Library/Application Support/Claude/claude_desktop_config.json:

{
  "mcpServers": {
    "florida-club-admin": {
      "command": "node",
      "args": ["--import", "tsx/esm", "src/mcp/stdio.ts"],
      "cwd": "${backendDir}",
      "env": { "MCP_API_KEY": "${plaintext}" }
    }
  }
}

For Claude Code instead:
  claude mcp add florida-club-admin \\
    --env MCP_API_KEY=${plaintext} \\
    -- node --import tsx/esm ${backendDir}/src/mcp/stdio.ts

── Option B: Remote over HTTP (Claude.ai / any MCP client) ──────────────────
URL:     https://<your-backend-host>/api/mcp
Header:  Authorization: Bearer ${plaintext}

For Claude Code against the remote server:
  claude mcp add --transport http florida-club-admin \\
    https://<your-backend-host>/api/mcp \\
    --header "Authorization: Bearer ${plaintext}"
`);
    await mongoose.disconnect();
}
main().catch((err) => {
    console.error('Failed to create MCP API key:', err);
    process.exit(1);
});
//# sourceMappingURL=createMcpApiKey.js.map