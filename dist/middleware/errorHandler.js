import { ApiError } from '../lib/errors.js';
export function errorHandler(err, req, res, _next) {
    const nodeEnv = process.env['NODE_ENV'];
    if (err instanceof ApiError) {
        if (err.status === 429 && err.opts?.['Retry-After']) {
            res.set('Retry-After', err.opts['Retry-After']);
        }
        res.status(err.status ?? 500).json({
            message: `${err.status} - ${err.message} - ${req.path}`,
            userMessage: err.message,
            info: err.opts,
        });
        return;
    }
    const anyErr = err;
    const status = anyErr.status ?? anyErr.httpCode ?? 500;
    const message = anyErr.message ?? 'Internal Server Error';
    if (status >= 400 && status < 500) {
        res.status(status).json({ message });
        return;
    }
    const debug = nodeEnv !== 'production' ? { stack: anyErr.stack, err: anyErr } : {};
    res.status(500).json({ message: 'Internal Server Error', ...debug });
}
//# sourceMappingURL=errorHandler.js.map