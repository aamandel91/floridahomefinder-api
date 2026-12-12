import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import type SendGridService from './sendgrid.js';
import type RepliersClients from './repliers/clients.js';
export interface ProcessResult {
    processed: number;
    failed: number;
    skipped: number;
}
export interface RegisterWebhookResult {
    webhookId: number;
    subscriptionId: string;
}
export declare class ListingAlertsService {
    private logger;
    private config;
    private sendgrid;
    private repliersClients;
    constructor(logger: Logger, config: AppConfig, sendgrid: SendGridService, repliersClients: RepliersClients);
    /**
     * Pull a batch of `received` events and process each one. Marks events as
     * `processed`, `skipped`, or `failed` after attempting dispatch.
     */
    processWebhookEvents(batchSize?: number): Promise<ProcessResult>;
    private dispatchEvent;
    private handleListingUpdated;
    /**
     * Register a new webhook subscription with Repliers for `event` and store it
     * locally so the handshake receiver can match it.
     */
    registerWebhook(event: string, targetUrl: string): Promise<RegisterWebhookResult>;
    private buildUnsubscribeUrl;
    private buildListingUrl;
    private buildEmailContent;
}
//# sourceMappingURL=listingAlerts.d.ts.map