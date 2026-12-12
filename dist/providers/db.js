import dns from 'node:dns';
import mongoose from 'mongoose';
const PUBLIC_DNS = ['1.1.1.1', '8.8.8.8'];
let connection = null;
/** mongodb+srv hosts need a DNS SRV lookup before the driver can connect. */
function srvHostname(uri) {
    if (!uri.startsWith('mongodb+srv://'))
        return null;
    const match = uri.match(/^mongodb\+srv:\/\/(?:[^@/]+@)?([^/?:,]+)/i);
    return match?.[1] ?? null;
}
/**
 * Node on Windows sometimes uses 127.0.0.1 for DNS even when no local resolver
 * is listening. SRV lookups then fail with ECONNREFUSED while the OS resolver
 * still works. Fall back to public DNS only in that case.
 */
async function ensureSrvDns(uri) {
    const host = srvHostname(uri);
    if (!host)
        return;
    const name = `_mongodb._tcp.${host}`;
    try {
        await dns.promises.resolveSrv(name);
        return;
    }
    catch (err) {
        const code = err.code;
        if (code !== 'ECONNREFUSED' && code !== 'ETIMEOUT' && code !== 'ESERVFAIL')
            throw err;
    }
    console.warn(`[DB] DNS ${dns.getServers().join(', ') || '(none)'} refused SRV lookup for ${host}; retrying via ${PUBLIC_DNS.join(', ')}`);
    dns.setServers(PUBLIC_DNS);
    await dns.promises.resolveSrv(name);
}
export async function connectDB(config) {
    if (connection)
        return;
    await ensureSrvDns(config.db.uri);
    await mongoose.connect(config.db.uri, {
        maxPoolSize: 5,
        minPoolSize: 1,
    });
    connection = mongoose;
    console.log('[DB] Connected to MongoDB:', config.db.uri.replace(/\/\/.*@/, '//*:*@'));
}
export function getDB() {
    if (!connection)
        throw new Error('MongoDB not connected. Call connectDB() first.');
    return mongoose;
}
//# sourceMappingURL=db.js.map