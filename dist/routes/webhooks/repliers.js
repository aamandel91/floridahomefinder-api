import { Router } from 'express';
import { RepliersWebhookEventModel, RepliersWebhookSubscriptionModel, } from '../../models/RepliersWebhook.js';
import { logger, listingAlertsService } from '../../services/instances.js';
import config from '../../config.js';
const router = Router();
function headerStr(headers, name) {
    const v = headers[name] ?? headers[name.toLowerCase()];
    if (Array.isArray(v))
        return v[0];
    return typeof v === 'string' ? v : undefined;
}
function redactSecret(row) {
    const { hookSecret, hook_secret, ...rest } = row;
    const secret = hookSecret ?? hook_secret;
    return { ...rest, has_hook_secret: !!secret };
}
router.get('/subscriptions', async (req, res, next) => {
    try {
        const rows = await RepliersWebhookSubscriptionModel.find()
            .sort({ createdAt: -1 })
            .lean();
        res.json({
            subscriptions: rows.map((r) => redactSecret({ ...r, id: r._id, hook_secret: r.hookSecret })),
        });
    }
    catch (err) {
        next(err);
    }
});
router.post('/subscriptions', async (req, res, next) => {
    try {
        const { webhookId, event, targetUrl, configuration } = req.body;
        if (!webhookId || !event || !targetUrl) {
            return res
                .status(400)
                .json({ message: 'webhookId, event, and targetUrl are required' });
        }
        const row = await RepliersWebhookSubscriptionModel.create({
            webhookId,
            event,
            targetUrl,
            hookSecret: '',
            configuration,
            active: true,
        });
        res.json({
            subscription: redactSecret({
                ...row.toObject(),
                id: row.id,
                hook_secret: row.hookSecret,
            }),
        });
    }
    catch (err) {
        next(err);
    }
});
/**
 * POST /subscriptions/register
 *
 * Calls the Repliers API to create a new webhook subscription for `event`
 * (defaults to "listing.updated") and stores the pending subscription locally
 * so the handshake receiver (POST /) can match it by webhookId.
 *
 * Body: { event?: string, targetUrl?: string }
 *   - targetUrl defaults to LISTING_ALERTS_WEBHOOK_TARGET_URL env var.
 *   - Requires x-cron-secret header (reuses the same cron secret for simplicity).
 */
router.post('/subscriptions/register', async (req, res, next) => {
    try {
        const { event = 'listing.updated', targetUrl } = req.body;
        const resolvedUrl = targetUrl || config.listingAlerts.webhook_target_url;
        if (!resolvedUrl) {
            return res.status(400).json({
                message: 'targetUrl is required (or set LISTING_ALERTS_WEBHOOK_TARGET_URL)',
            });
        }
        const result = await listingAlertsService.registerWebhook(event, resolvedUrl);
        res.json({
            ok: true,
            webhookId: result.webhookId,
            subscriptionId: result.subscriptionId,
            event,
            targetUrl: resolvedUrl,
            note: 'Awaiting Repliers handshake — subscription will activate automatically.',
        });
    }
    catch (err) {
        next(err);
    }
});
router.delete('/subscriptions/:id', async (req, res, next) => {
    try {
        await RepliersWebhookSubscriptionModel.deleteOne({ _id: req.params.id });
        res.json({ ok: true });
    }
    catch (err) {
        next(err);
    }
});
router.get('/events', async (req, res, next) => {
    try {
        const limit = Math.min(Number(req.query['limit']) || 50, 500);
        const rows = await RepliersWebhookEventModel.find()
            .sort({ createdAt: -1 })
            .limit(limit)
            .lean();
        res.json({ events: rows });
    }
    catch (err) {
        next(err);
    }
});
router.post('/', async (req, res, next) => {
    try {
        const headers = req.headers;
        const hookSecret = headerStr(headers, 'x-hook-secret');
        const apiKey = headerStr(headers, 'x-api-key');
        const body = req.body || {};
        const isEmptyBody = Object.keys(body).length === 0;
        if (hookSecret && isEmptyBody) {
            logger.info({ data: { hasSecret: true } }, '[webhook:repliers] handshake received');
            const webhookIdHeader = headerStr(headers, 'x-webhook-id');
            let row;
            if (webhookIdHeader) {
                row = await RepliersWebhookSubscriptionModel.findOne({
                    webhookId: Number(webhookIdHeader),
                });
            }
            if (!row) {
                row = await RepliersWebhookSubscriptionModel.findOne({ hookSecret: '' })
                    .sort({ createdAt: -1 });
            }
            if (row) {
                row.hookSecret = hookSecret;
                row.active = true;
                await row.save();
            }
            else {
                logger.warn({ data: { headerWebhookId: webhookIdHeader } }, '[webhook:repliers] handshake: no matching subscription row');
            }
            res.set('X-Hook-Secret', hookSecret);
            return res.status(200).send('');
        }
        if (!apiKey) {
            logger.warn('[webhook:repliers] event missing x-api-key');
            return res.status(401).json({ error: 'unauthorized' });
        }
        const sub = await RepliersWebhookSubscriptionModel.findOne({
            hookSecret: apiKey,
            active: true,
        });
        if (!sub) {
            logger.warn('[webhook:repliers] event with unrecognized x-api-key');
            return res.status(401).json({ error: 'unauthorized' });
        }
        const eventName = body['event'] ||
            body['type'] ||
            sub.event ||
            'unknown';
        await RepliersWebhookEventModel.create({
            webhookSubscriptionId: sub._id,
            event: eventName,
            payload: body,
            status: 'received',
        });
        logger.info({ data: { event: eventName, subscriptionId: sub.id } }, '[webhook:repliers] event queued');
        res.json({ ok: true });
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=repliers.js.map