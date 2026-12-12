import { createTransport, SendMailOptions } from 'nodemailer';
import type { AppConfig } from '../config.js';
export type SmtpSendOptions = {
    to: string;
    subject: string;
    text: string;
} & Exclude<SendMailOptions, 'from'>;
export type SendMessageInfo = unknown;
export type Transport = ReturnType<typeof createTransport>;
export default class SmtpService {
    private config;
    transport?: Transport;
    constructor(config: AppConfig);
    send(options: SmtpSendOptions): Promise<SendMessageInfo>;
}
//# sourceMappingURL=smtp.d.ts.map