import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
export interface SendGridSendOpts {
    to: {
        email: string;
        name?: string;
    };
    fromName: string;
    subject: string;
    html: string;
    text?: string;
    /**
     * Where direct replies should land. If omitted, we generate a
     * `reply+<encoded-assignment>@<inboundReplyDomain>` address that the
     * inbound-parse receiver decodes to find the assigned agent.
     */
    replyTo?: string;
    /**
     * If provided, we encode { userId, agentId } into the reply-to address so
     * the inbound webhook can route the reply back to the right agent without
     * a DB lookup on the encoded id alone.
     */
    assignment?: {
        userId: number;
        agentId: number;
    };
    customHeaders?: Record<string, string>;
    templateId?: string;
    dynamicTemplateData?: Record<string, unknown>;
    customArgs?: Record<string, string>;
}
export interface SendGridSendResult {
    messageId: string | null;
    skipped?: 'sendgrid-disabled';
}
/**
 * Encodes { userId, agentId } as a URL-safe base64 token suitable for the
 * local-part of an email address (`reply+<token>@...`). Used by both
 * outgoing send (to set Reply-To) and the inbound webhook (to decode).
 */
export declare function encodeAssignment(userId: number, agentId: number): string;
export declare function decodeAssignment(token: string): {
    userId: number;
    agentId: number;
} | null;
/**
 * Wraps @sendgrid/mail. From-name is per-message (the assigned agent's name)
 * but the From-email is always the tenant's notifications sender
 * (contact.notificationsEmail, e.g. notifications@floridacountryclubhomes.com;
 * overridable via SENDGRID_FROM_EMAIL) so SPF/DKIM stay aligned with the
 * sending domain.
 *
 * If SENDGRID_API_KEY is unset, send() is a no-op that logs and returns
 * { messageId: null, skipped: 'sendgrid-disabled' }. This lets the
 * notification-flow code be wired in W3 without breaking local dev.
 */
export default class SendGridService {
    private logger;
    private config;
    private initialized;
    constructor(logger: Logger, config: AppConfig);
    send(opts: SendGridSendOpts): Promise<SendGridSendResult>;
    /**
     * Used by the inbound-parse receiver to forward a client reply to the
     * assigned agent. Plain forward, no template — preserves the body verbatim.
     */
    forwardReplyToAgent(opts: {
        agentEmail: string;
        agentName?: string;
        fromClient: {
            email: string;
            name?: string;
        };
        subject: string;
        bodyText: string;
        bodyHtml?: string;
    }): Promise<SendGridSendResult>;
}
//# sourceMappingURL=sendgrid.d.ts.map