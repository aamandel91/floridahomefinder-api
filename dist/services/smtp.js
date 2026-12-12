import { createTransport } from 'nodemailer';
export default class SmtpService {
    config;
    transport;
    constructor(config) {
        this.config = config;
        if (this.config.smtp.enabled) {
            this.transport = createTransport({
                service: 'gmail',
                auth: {
                    user: this.config.smtp.user,
                    pass: this.config.smtp.app_password
                }
            });
        }
    }
    async send(options) {
        if (!this.transport) {
            return Promise.reject(new Error('SMTP transport is not configured'));
        }
        return this.transport.sendMail({
            ...options,
            from: this.config.smtp.user
        });
    }
}
//# sourceMappingURL=smtp.js.map