import config from '../config.js';
import _debug from 'debug';
const debug = _debug('repliers:lib:xffprovider');
export function sanitizeIpAddr(ip) {
    return ip.replace(/::ffff:/g, '').trim();
}
export class XFFProvider {
    xff = '';
    shouldProxy = false;
    constructor(req, enable = false) {
        if (req) {
            this.xff = this.getClientIp(req);
            if (this.isSsgRequest(req)) {
                this.shouldProxy = false;
            }
            else {
                this.shouldProxy = enable;
            }
            debug(`x-forwarded-for: ${req.headers['x-forwarded-for']}, passed downstream: ${this.xff}`);
        }
    }
    isEnabled() {
        return (this.shouldProxy &&
            config.repliers.proxy_xff &&
            this.xff.length > 0);
    }
    getHeader() {
        return this.xff;
    }
    getClientIp(req) {
        const xForwardedFor = req.headers['x-forwarded-for'];
        if (!xForwardedFor || typeof xForwardedFor !== 'string') {
            return '';
        }
        const ips = xForwardedFor.split(',');
        const lastIndex = ips.length - 1;
        const lastIp = typeof ips[lastIndex] === 'string' ? sanitizeIpAddr(ips[lastIndex]) : '';
        switch (true) {
            case this.isSsrRequest(req):
                return this.getClientIpBehindSSR(ips);
            case this.isSsgRequest(req):
                return '';
            default:
                return lastIp;
        }
    }
    isSsrRequest(req) {
        const nextToken = req.headers['x-forwarded-for-token'];
        const ssrToken = config.xff.ssr_token;
        debug(`[isSsrRequest]: nextToken: ${String(nextToken)}, expectedToken: ${ssrToken}`);
        return !!nextToken && nextToken === ssrToken;
    }
    isSsgRequest(req) {
        const nextToken = req.headers['x-forwarded-for-token'];
        const ssgToken = config.xff.ssg_token;
        debug(`[isSsgRequest]: nextToken: ${String(nextToken)}, expectedToken: ${ssgToken}`);
        return !!nextToken && nextToken === ssgToken;
    }
    getClientIpBehindSSR(ips) {
        let offset = config.xff.ssr_ipaddr_offset;
        while (0 < offset) {
            const desiredIndex = ips.length - offset;
            if (desiredIndex < 0 || typeof ips[desiredIndex] !== 'string') {
                debug(`[getClientIpBehindSSR]: offset ${offset} -> ${desiredIndex} is out of bounds for ips: ${ips}. Decreasing offset`);
                offset -= 1;
                continue;
            }
            return sanitizeIpAddr(ips[desiredIndex]);
        }
        return '';
    }
}
//# sourceMappingURL=xffprovider.js.map