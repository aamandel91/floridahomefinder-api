import jwt from 'jsonwebtoken';
import { UserRole } from '../constants.js';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = dirname(fileURLToPath(import.meta.url));
function getPublicKey() {
    const envKey = process.env['JWT_PUBLIC_KEY'];
    if (envKey) {
        return envKey.replace(/\\n/g, '\n');
    }
    try {
        return readFileSync(join(__dirname, '../../keys/public.pem'), 'utf8');
    }
    catch {
        throw new Error('JWT_PUBLIC_KEY env variable or keys/public.pem file is required');
    }
}
function getPrivateKey() {
    const envKey = process.env['JWT_PRIVATE_KEY'];
    if (envKey) {
        return Buffer.from(envKey.replace(/\\n/g, '\n'), 'utf8');
    }
    try {
        return readFileSync(join(__dirname, '../../keys/private.pem'));
    }
    catch {
        throw new Error('JWT_PRIVATE_KEY env variable or keys/private.pem file is required');
    }
}
export const jwtKeys = {
    get public() { return getPublicKey(); },
    get private() { return getPrivateKey(); },
};
export function requireAuth(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
        res.status(401).json({ message: 'Unauthorized' });
        return;
    }
    const token = authHeader.slice(7);
    try {
        const decoded = jwt.verify(token, jwtKeys.public, { algorithms: ['RS256'] });
        req.user = decoded;
        next();
    }
    catch (err) {
        res.status(401).json({ message: 'Unauthorized: ' + err.message });
    }
}
/**
 * Requires a valid admin JWT (role Admin or Root).
 * Returns 401 if no/invalid token, 403 if token exists but lacks admin role.
 */
export function requireAdminApi(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
        res.status(401).json({ message: 'Unauthorized' });
        return;
    }
    const token = authHeader.slice(7);
    let decoded;
    try {
        decoded = jwt.verify(token, jwtKeys.public, { algorithms: ['RS256'] });
    }
    catch (err) {
        res.status(401).json({ message: 'Unauthorized: ' + err.message });
        return;
    }
    const role = decoded.role;
    const allowed = String(role) === String(UserRole.Admin) ||
        Number(role) === UserRole.Admin ||
        String(role) === String(UserRole.Root) ||
        Number(role) === UserRole.Root;
    if (!allowed) {
        res.status(403).json({ message: 'Forbidden' });
        return;
    }
    req.user = decoded;
    next();
}
export function optionalAuth(req, _res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
        next();
        return;
    }
    const token = authHeader.slice(7);
    try {
        const decoded = jwt.verify(token, jwtKeys.public, { algorithms: ['RS256'] });
        req.user = decoded;
    }
    catch {
        // ignore invalid token in passthrough mode
    }
    next();
}
//# sourceMappingURL=auth.js.map