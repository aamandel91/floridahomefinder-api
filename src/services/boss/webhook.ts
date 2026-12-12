import type { Logger } from 'pino'
import type { AppConfig } from '../../config.js'
import { BossWebhooksEventDto } from '../../validate/webhooks.js'

/**
 * Simplified Boss webhook handler for Express deployment (no NATS queue).
 */
export default class BossWebhooksService {
  constructor(
    private logger: Logger,
    private _config: AppConfig,
  ) {}

  async handlePeopleEvents(
    value: BossWebhooksEventDto<any> & { correlationId?: string },
  ) {
    this.logger.info(
      { data: { event: value.event, correlationId: value.correlationId } },
      '[BossWebhooksService.handlePeopleEvents]: received',
    )
    return { ok: true, event: value.event }
  }
}
