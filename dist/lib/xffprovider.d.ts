import type { Request } from 'express';
export declare function sanitizeIpAddr(ip: string): string;
export declare class XFFProvider {
    private xff;
    private shouldProxy;
    constructor(req?: Request, enable?: boolean);
    isEnabled(): boolean;
    getHeader(): string;
    private getClientIp;
    private isSsrRequest;
    private isSsgRequest;
    private getClientIpBehindSSR;
}
//# sourceMappingURL=xffprovider.d.ts.map