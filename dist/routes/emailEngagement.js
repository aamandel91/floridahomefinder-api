import { Router } from 'express';
import { PIXEL_GIF, buildClickActivityFromToken, claimEmailOpen, } from '../services/emailEngagement.js';
import { trackLeadActivitySafe } from '../services/leadActivity.js';
import { leadRateLimit } from '../middleware/rateLimit.js';
import { logger } from '../services/instances.js';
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
const router = Router();
function respondPixel(res) {
    res.set({
        'Content-Type': 'image/gif',
        'Content-Length': String(PIXEL_GIF.length),
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        Expires: '0',
    });
    res.send(PIXEL_GIF);
}
router.get('/open/:token', async (req, res) => {
    // Always return the pixel — a bad token must never break the email render.
    respondPixel(res);
    try {
        const result = await claimEmailOpen(req.params.token);
        if (!result)
            return;
        if (!result.fresh)
            return; // already recorded for this recipient/campaign/day
        await trackLeadActivitySafe(result.activity);
        logger.info({
            data: {
                email: result.activity.email,
                campaign: result.activity.metadata?.['campaign'],
            },
        }, '[emailEngagement] open recorded');
    }
    catch (err) {
        logger.error({ err }, '[emailEngagement] open recording failed');
    }
});
router.post('/click', leadRateLimit, async (req, res) => {
    const { token, landingUrl } = (req.body ?? {});
    if (!token || typeof token !== 'string') {
        return res.status(400).json({ message: 'token is required' });
    }
    const activity = await buildClickActivityFromToken(token, landingUrl);
    if (!activity) {
        // Invalid/expired token — the listing page still works, we just can't
        // identify the lead. 200 keeps the client quiet.
        return res.json({ success: true, identified: false });
    }
    await trackLeadActivitySafe(activity);
    logger.info({
        data: {
            email: activity.email,
            mlsNumber: activity.property?.mlsNumber,
            campaign: activity.metadata?.['campaign'],
        },
    }, '[emailEngagement] click recorded');
    return res.json({ success: true, identified: true, email: activity.email });
});
export default router;
//# sourceMappingURL=emailEngagement.js.map