import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import xss from 'xss';
import router from './routes/index.js';
import { errorHandler } from './middleware/errorHandler.js';
import { ApiError } from './lib/errors.js';
import config from './config.js';
const app = express();
// Trust the first proxy hop so rate limiters and IP-based logic see the real
// client IP from X-Forwarded-For rather than the proxy's internal address.
app.set('trust proxy', 1);
// Security & compression
app.use(helmet({ contentSecurityPolicy: false }));
app.use(compression());
// CORS
const validOrigins = config.app.cors.validDomains;
const isDev = process.env['NODE_ENV'] !== 'production';
app.use(cors({
    origin: (origin, cb) => {
        if (!origin) {
            cb(null, true);
            return;
        }
        const normalized = origin.replace(/\/$/, '');
        if (validOrigins.some((d) => normalized.startsWith(d.replace(/\/$/, '')))) {
            cb(null, true);
            return;
        }
        // Local ngrok / tunnel previews hit the backend with a rotating https origin.
        if (isDev &&
            /^https:\/\/[a-z0-9-]+\.ngrok(-free)?\.app$/i.test(normalized)) {
            cb(null, true);
            return;
        }
        cb(new Error('Not allowed by CORS'));
    },
    credentials: true,
}));
// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
// XSS sanitisation (applied to req.body keys)
app.use((req, _res, next) => {
    if (req.body && typeof req.body === 'object') {
        const sanitise = (obj) => {
            const out = {};
            for (const [k, v] of Object.entries(obj)) {
                if (typeof v === 'string')
                    out[k] = xss(v);
                else if (v && typeof v === 'object' && !Array.isArray(v))
                    out[k] = sanitise(v);
                else
                    out[k] = v;
            }
            return out;
        };
        req.body = sanitise(req.body);
    }
    next();
});
// Routes
app.use('/api', router);
// 404 handler
app.use((_req, _res, next) => {
    next(new ApiError('Not Found', 404));
});
// Global error handler
app.use(errorHandler);
export default app;
//# sourceMappingURL=app.js.map