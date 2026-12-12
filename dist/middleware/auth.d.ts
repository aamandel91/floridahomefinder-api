import { Request, Response, NextFunction } from 'express';
import { JwtPayload } from 'jsonwebtoken';
export declare const jwtKeys: {
    readonly public: string;
    readonly private: Buffer;
};
declare global {
    namespace Express {
        interface Request {
            user?: JwtPayload & {
                email?: string;
                sub?: string;
                role?: number | string;
                jti?: string;
                exp?: number;
                iat?: number;
                orgId?: string | number;
                userId?: number;
            };
            orgId?: string | number;
        }
    }
}
export declare function requireAuth(req: Request, res: Response, next: NextFunction): void;
/**
 * Requires a valid admin JWT (role Admin or Root).
 * Returns 401 if no/invalid token, 403 if token exists but lacks admin role.
 */
export declare function requireAdminApi(req: Request, res: Response, next: NextFunction): void;
export declare function optionalAuth(req: Request, _res: Response, next: NextFunction): void;
//# sourceMappingURL=auth.d.ts.map