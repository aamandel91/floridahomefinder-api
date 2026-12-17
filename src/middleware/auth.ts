import { Request, Response, NextFunction } from 'express'
import jwt, { JwtPayload } from 'jsonwebtoken'
import { ApiError } from '../lib/errors.js'
import { UserRole } from '../constants.js'
import { sureSendUserByEmail } from '../services/tourRequestText.js'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

function getPublicKey(): string {
  const envKey = process.env['JWT_PUBLIC_KEY']
  if (envKey) {
    return envKey.replace(/\\n/g, '\n')
  }
  try {
    return readFileSync(join(__dirname, '../../keys/public.pem'), 'utf8')
  } catch {
    throw new Error('JWT_PUBLIC_KEY env variable or keys/public.pem file is required')
  }
}

function getPrivateKey(): Buffer {
  const envKey = process.env['JWT_PRIVATE_KEY']
  if (envKey) {
    return Buffer.from(envKey.replace(/\\n/g, '\n'), 'utf8')
  }
  try {
    return readFileSync(join(__dirname, '../../keys/private.pem'))
  } catch {
    throw new Error('JWT_PRIVATE_KEY env variable or keys/private.pem file is required')
  }
}

export const jwtKeys = {
  get public(): string { return getPublicKey() },
  get private(): Buffer { return getPrivateKey() },
}

// Augment Express Request
declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload & {
        email?: string
        sub?: string
        role?: number | string
        jti?: string
        exp?: number
        iat?: number
        orgId?: string | number
        userId?: number
      }
      orgId?: string | number
    }
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ message: 'Unauthorized' })
    return
  }
  const token = authHeader.slice(7)
  try {
    const decoded = jwt.verify(token, jwtKeys.public, { algorithms: ['RS256'] }) as JwtPayload
    req.user = decoded
    next()
  } catch (err: any) {
    res.status(401).json({ message: 'Unauthorized: ' + err.message })
  }
}

/**
 * Requires a valid team JWT: Admin or Root, or anyone signed in whose email is
 * a SureSend user (Andy 2026-12-17: team access follows SureSend, not
 * Repliers). For team tools such as the open house host list.
 */
export async function requireTeamApi(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ message: 'Unauthorized' })
    return
  }
  let decoded: JwtPayload
  try {
    decoded = jwt.verify(authHeader.slice(7), jwtKeys.public, { algorithms: ['RS256'] }) as JwtPayload
  } catch (err: any) {
    res.status(401).json({ message: 'Unauthorized: ' + err.message })
    return
  }
  const role = Number(decoded.role)
  if (role !== UserRole.Admin && role !== UserRole.Root) {
    // A site sign-in's email counts only when Google or an emailed link proved
    // it (anyone can register an email without a password).
    if (decoded.role === 'site_user' && decoded.emailVerified !== true) {
      res.status(403).json({ message: 'Forbidden: sign in with Google using your SureSend email' })
      return
    }
    const user = await sureSendUserByEmail(decoded.email).catch(() => null)
    if (!user) {
      res.status(403).json({ message: 'Forbidden: sign in with your SureSend email' })
      return
    }
  }
  req.user = decoded
  next()
}

/**
 * Requires a valid admin JWT (role Admin or Root).
 * Returns 401 if no/invalid token, 403 if token exists but lacks admin role.
 */
export function requireAdminApi(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ message: 'Unauthorized' })
    return
  }
  const token = authHeader.slice(7)
  let decoded: JwtPayload
  try {
    decoded = jwt.verify(token, jwtKeys.public, { algorithms: ['RS256'] }) as JwtPayload
  } catch (err: any) {
    res.status(401).json({ message: 'Unauthorized: ' + err.message })
    return
  }
  const role = decoded.role
  const allowed =
    String(role) === String(UserRole.Admin) ||
    Number(role) === UserRole.Admin ||
    String(role) === String(UserRole.Root) ||
    Number(role) === UserRole.Root
  if (!allowed) {
    res.status(403).json({ message: 'Forbidden' })
    return
  }
  req.user = decoded
  next()
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) {
    next()
    return
  }
  const token = authHeader.slice(7)
  try {
    const decoded = jwt.verify(token, jwtKeys.public, { algorithms: ['RS256'] }) as JwtPayload
    req.user = decoded
  } catch {
    // ignore invalid token in passthrough mode
  }
  next()
}
