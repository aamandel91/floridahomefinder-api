/**
 * Lead-engagement endpoints for email opens and clicks.
 *
 *   GET  /open/:token   — 1px tracking pixel embedded in listing emails.
 *   POST /click         — called by the site when a lead lands with an `le`
 *                         token + utm_medium=email in the URL.
 *
 * Both are unauthenticated by design: the HMAC-signed token is the credential
 * (same model as /unsubscribe). Clicks fire a SureSend `email_click` event
 * and return the recipient email so the site can ssIdentify the pixel. Opens
 * fire a day-deduped informational `email_open` event only.
 */
declare const router: import("express-serve-static-core").Router;
export default router;
//# sourceMappingURL=emailEngagement.d.ts.map