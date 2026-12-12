import Joi from 'joi';
import { BossWebhookEventName } from '../services/boss.js';
export interface BossWebhooksEventDto<EventType extends BossWebhookEventName> {
    eventId: string;
    eventCreated: string;
    event: EventType;
    resourceIds: number[];
    uri: string;
    correlationId: string;
}
export declare const bossWebhooksEventSchema: Joi.ObjectSchema<BossWebhooksEventDto<BossWebhookEventName>>;
//# sourceMappingURL=webhooks.d.ts.map