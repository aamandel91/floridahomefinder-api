import express, { Request, Response, NextFunction } from 'express'
import cors from 'cors'
import helmet from 'helmet'
import compression from 'compression'
import cookieParser from 'cookie-parser'
import xss from 'xss'
import router from './routes/index.js'
import { errorHandler } from './middleware/errorHandler.js'
import { ApiError } from './lib/errors.js'
import config from './config.js'
import { repliersContextMiddleware } from './lib/repliersContext.js'
import { mcpOAuthRouter } from './mcp/oauth.js'

const app = express()

// Trust the first proxy hop so rate limiters and IP-based logic see the real
// client IP from X-Forwarded-For rather than the proxy's internal address.
app.set('trust proxy', 1)

// Security & compression
app.use(helmet({ contentSecurityPolicy: false }))
app.use(compression())

// OAuth for MCP custom connectors (/.well-known/*, /register, /authorize,
// /token, /revoke, /oauth/approve). Before CORS: Claude's servers and the
// sign-in page's own form call these; they parse their own bodies.
app.use(mcpOAuthRouter())

// CORS
const validOrigins = config.app.cors.validDomains
const isDev = process.env['NODE_ENV'] !== 'production'
app.use(cors({
  origin: (origin, cb) => {
    if (!origin) {
      cb(null, true)
      return
    }
    const normalized = origin.replace(/\/$/, '')
    if (validOrigins.some((d) => normalized.startsWith(d.replace(/\/$/, '')))) {
      cb(null, true)
      return
    }
    // Local ngrok / tunnel previews hit the backend with a rotating https origin.
    if (
      isDev &&
      /^https:\/\/[a-z0-9-]+\.ngrok(-free)?\.app$/i.test(normalized)
    ) {
      cb(null, true)
      return
    }
    cb(new Error('Not allowed by CORS'))
  },
  credentials: true,
}))

// Body parsing
app.use(
  express.json({
    limit: '10mb',
    // Signed webhooks (SendGrid events) verify the exact bytes received.
    verify: (req, _res, buf) => {
      if (req.url?.includes('/webhooks/sendgrid-events')) (req as unknown as { rawBody?: Buffer }).rawBody = buf
    },
  }),
)
app.use(express.urlencoded({ extended: true }))
app.use(cookieParser())

// XSS sanitisation (applied to req.body keys)
app.use((req: Request, _res: Response, next: NextFunction) => {
  if (req.body && typeof req.body === 'object') {
    const sanitise = (obj: Record<string, unknown>): Record<string, unknown> => {
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === 'string') out[k] = xss(v)
        else if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = sanitise(v as Record<string, unknown>)
        else out[k] = v
      }
      return out
    }
    req.body = sanitise(req.body)
  }
  next()
})

// Routes (each request gets its own Repliers visitor context)
app.use(repliersContextMiddleware)
app.use('/api', router)

// 404 handler
app.use((_req: Request, _res: Response, next: NextFunction) => {
  next(new ApiError('Not Found', 404))
})

// Global error handler
app.use(errorHandler)

export default app
