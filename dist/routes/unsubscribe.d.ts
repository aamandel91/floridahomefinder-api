declare const router: import("express-serve-static-core").Router;
/**
 * Helper: generate a signed unsubscribe URL for a given email.
 * Use this in email template builders to append to your site's base URL:
 *   `/unsubscribe?email=<email>&token=<token>`
 */
export declare function buildUnsubscribeUrl(baseUrl: string, email: string): string;
export default router;
//# sourceMappingURL=unsubscribe.d.ts.map