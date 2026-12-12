import { Request, Response, NextFunction } from 'express';
/**
 * Login attempts: 10 requests per 15 minutes per IP.
 * Covers site-login, admin-login, and the OTP login flow.
 */
export declare const loginRateLimit: import("express-rate-limit").RateLimitRequestHandler;
/**
 * Registration: 5 accounts per hour per IP.
 * Covers /register, /site-signup, and /signup.
 */
export declare const registerRateLimit: import("express-rate-limit").RateLimitRequestHandler;
/**
 * Magic-link redeem: 20 requests per 15 minutes per IP.
 * Higher ceiling because legitimate users may click links from multiple devices/tabs.
 */
export declare const magicLinkRateLimit: import("express-rate-limit").RateLimitRequestHandler;
/**
 * Public CRM lead capture: 10 requests per minute per IP.
 */
export declare const leadRateLimit: import("express-rate-limit").RateLimitRequestHandler;
/**
 * Block all search requests that do NOT originate from the site's frontend.
 * Passes when:
 *  1. Browser request with Origin/Referer matching allowed domains, OR
 *  2. Server-side Next.js SSR with valid X-Site-Token header.
 * Scrapers hitting the backend directly get 403.
 */
export declare function requireSiteOrigin(req: Request, res: Response, next: NextFunction): void;
export declare const searchRateLimit: (_req: Request, _res: Response, next: NextFunction) => void;
export declare function unauthPageSizeCap(_req: Request, _res: Response, next: NextFunction): void;
//# sourceMappingURL=rateLimit.d.ts.map