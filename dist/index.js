import 'dotenv/config';
import http from 'node:http';
import app from './app.js';
import config from './config.js';
import { connectDB } from './providers/db.js';
import { startInProcessCrons } from './lib/inProcessCrons.js';
import pino from 'pino';
const logger = pino({ level: config.app.loglevel || 'info' });
async function main() {
    await connectDB(config);
    const server = http.createServer(app);
    server.listen(config.app.port, () => {
        logger.info(`Server running on port ${config.app.port}`);
        startInProcessCrons(config, logger);
    });
    process.on('SIGINT', () => {
        logger.info('Shutting down');
        server.close(() => process.exit(0));
    });
    process.on('SIGTERM', () => {
        logger.info('Shutting down');
        server.close(() => process.exit(0));
    });
}
main().catch((err) => {
    console.error('Fatal startup error:', err);
    process.exit(1);
});
//# sourceMappingURL=index.js.map