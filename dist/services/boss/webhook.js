/**
 * Simplified Boss webhook handler for Express deployment (no NATS queue).
 */
export default class BossWebhooksService {
    logger;
    _config;
    constructor(logger, _config) {
        this.logger = logger;
        this._config = _config;
    }
    async handlePeopleEvents(value) {
        this.logger.info({ data: { event: value.event, correlationId: value.correlationId } }, '[BossWebhooksService.handlePeopleEvents]: received');
        return { ok: true, event: value.event };
    }
}
//# sourceMappingURL=webhook.js.map