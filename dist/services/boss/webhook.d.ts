import type { Logger } from 'pino';
import type { AppConfig } from '../../config.js';
import { BossWebhooksEventDto } from '../../validate/webhooks.js';
/**
 * Simplified Boss webhook handler for Express deployment (no NATS queue).
 */
export default class BossWebhooksService {
    private logger;
    private _config;
    constructor(logger: Logger, _config: AppConfig);
    handlePeopleEvents(value: BossWebhooksEventDto<any> & {
        correlationId?: string;
    }): Promise<{
        ok: boolean;
        event: any;
    }>;
}
//# sourceMappingURL=webhook.d.ts.map