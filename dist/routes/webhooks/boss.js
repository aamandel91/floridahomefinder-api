import { Router } from 'express';
import { bossWebhooksEventSchema } from '../../validate/webhooks.js';
import { bossWebhooksService, logger } from '../../services/instances.js';
const router = Router();
router.post('/people', async (req, res, next) => {
    try {
        const { error, value } = bossWebhooksEventSchema.validate({ ...req.body });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        logger.info({ data: { body: value } }, 'POST /people body');
        const result = await bossWebhooksService.handlePeopleEvents({
            ...value,
            correlationId: req.headers['x-correlation-id'] || '',
        });
        res.json(result);
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=boss.js.map