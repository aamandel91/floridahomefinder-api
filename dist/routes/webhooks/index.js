import { Router } from 'express';
import bossWebhooksRouter from './boss.js';
import repliersWebhooksRouter from './repliers.js';
import sendgridInboundRouter from './sendgrid-inbound.js';
const router = Router();
router.use('/boss', bossWebhooksRouter);
router.use('/repliers', repliersWebhooksRouter);
router.use('/sendgrid-inbound', sendgridInboundRouter);
export default router;
//# sourceMappingURL=index.js.map