import { Router } from 'express'
import bossWebhooksRouter from './boss.js'
import repliersWebhooksRouter from './repliers.js'
import sendgridInboundRouter from './sendgrid-inbound.js'
import sendgridEventsRouter from './sendgrid-events.js'
import twilioSmsRouter from './twilio-sms.js'

const router = Router()

router.use('/boss', bossWebhooksRouter)
router.use('/repliers', repliersWebhooksRouter)
router.use('/sendgrid-inbound', sendgridInboundRouter)
router.use('/sendgrid-events', sendgridEventsRouter)
router.use('/twilio-sms', twilioSmsRouter)

export default router
