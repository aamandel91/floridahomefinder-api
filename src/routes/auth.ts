import crypto from 'node:crypto'
import { promisify } from 'node:util'
import bcryptjs from 'bcryptjs'
import { Router, Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import {
  authEmbedSchema,
  authRepliersTokenSchema,
  userLoginSchema,
  userOtpSchema,
  userSignupSchema,
} from '../validate/auth.js'
import { oauthUrlSchema } from '../validate/oauth.js'
import { UserRole } from '../constants.js'
import config from '../config.js'
import { verifyGoogleIdToken } from '../services/oauth/googleIdToken.js'
import { cleanPersonName } from '../services/personName.js'
import { requireAuth, requireAdminApi, jwtKeys } from '../middleware/auth.js'
import { loginRateLimit, registerRateLimit, magicLinkRateLimit } from '../middleware/rateLimit.js'
import { blockSpamCountries } from '../middleware/spamGuard.js'
import { toSiteUserRecord } from '../services/repliersClients.js'
import { AdminUserModel } from '../models/AdminUser.js'
import { OrganizationModel } from '../models/Organization.js'
import { tenant as backendTenant } from '../config/tenant.config.js'
import { SiteUserModel } from '../models/SiteUser.js'
import {
  authService,
  oauthService,
  magicLinkService,
  repliersClientsService,
  favoritesService,
  sendgridService,
  logger,
  listingsService,
  siteSavedSearchDigestService,
} from '../services/instances.js'
import { fetchListing, listingAlertFilters } from '../services/listingAlertSignup.js'
import { recordReturnVisit } from '../services/returnVisit.js'
import { addSoldAlert } from '../services/soldAlerts.js'
import { parseSoldAlertArea } from '../services/soldAlertPicks.js'
import { NeighborhoodPageModel } from '../models/NeighborhoodPage.js'
import { phoneMatchesPassword } from '../services/phoneLogin.js'
import { isValidUsOrCanadaPhone } from '../services/usCanadaPhone.js'
import { isSafeSitePath } from '../services/magicLink.js'
import {
  evaluateFavoriteRules,
  evaluateViewRules,
  touchSiteUserActivity,
} from '../services/leadTags.js'
import { recordListingView } from '../services/repeatView.js'
import { isValidVisitorId } from '../services/alsoViewed.js'
import { linkVisitorToUser, refreshAutoSearch } from '../services/autoSearch.js'
import { buildFavoriteActivity } from '../services/favoriteActivity.js'
import { sanitizeNote } from '../services/coBuyers.js'
import { trackLeadActivitySafe } from '../services/leadActivity.js'
import { buildSearchActivity } from '../services/searchActivity.js'
import { markLeadActivity } from '../services/suresendLeadFields.js'
import { noteEmail } from '../services/emailLayout.js'

const scryptAsync = promisify(crypto.scrypt)
const router = Router()

function validateProvider(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const { error, value } = oauthUrlSchema.validate({ provider: req.params.provider })
  if (error) {
    res.status(400).json({ message: error.message })
    return
  }
  ;(req as Request & { provider?: string }).provider = value.provider
  next()
}

function siteUserJwtPayload(user: { _id: unknown; email: string }, emailVerified = false) {
  return {
    email: user.email,
    sub: String(user._id),
    role: 'site_user',
    userId: String(user._id),
    // Only Google and emailed-link sign-ins prove the email. Team tools
    // (open house setup) trust a site sign-in's email only with this.
    ...(emailVerified ? { emailVerified: true } : {}),
  }
}

/** Public site-user shape. `isCompleteAccount` is true only with a phone (item 29). */
function publicSiteUser(user: {
  id?: unknown
  _id?: unknown
  email: string
  name?: string
  phone?: string
  contactPreference?: 'call' | 'text'
}) {
  return {
    id: String(user.id ?? user._id ?? ''),
    email: user.email,
    name: user.name,
    phone: user.phone,
    contactPreference: user.contactPreference,
    hasPhone: Boolean(user.phone),
    isCompleteAccount: Boolean(user.phone),
  }
}

function signSiteUserToken(user: { _id: unknown; email: string }, opts: { emailVerified?: boolean } = {}) {
  return jwt.sign(siteUserJwtPayload(user, opts.emailVerified), jwtKeys.private, {
    algorithm: 'RS256',
    expiresIn: '30d',
    issuer: process.env['JWT_ISSUER'] || 'http://repliers-proxy',
    jwtid: crypto.randomUUID(),
  })
}

async function verifySitePassword(password: string, passwordHash: string): Promise<boolean> {
  if (passwordHash.startsWith('$2')) {
    return bcryptjs.compare(password, passwordHash)
  }
  const [salt, storedHash] = passwordHash.split(':')
  if (!salt || !storedHash) return false
  const derived = (await scryptAsync(password, salt, 64)) as Buffer
  const actual = Buffer.from(derived.toString('hex'))
  const expected = Buffer.from(storedHash)
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
}

async function registerSiteUser(req: Request, res: Response, next: NextFunction) {
  try {
    const { email, password, name, phone } = req.body as {
      email?: string
      password?: string
      name?: string
      phone?: string
    }
    // Sierra-style sign-up (Andy 2026-12-14): email, name and phone, no
    // password. A password is still accepted when a caller sends one.
    if (!email || !email.includes('@')) {
      return res.status(400).json({ message: 'Enter a valid email address' })
    }
    if (password !== undefined && password !== '' && password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' })
    }
    // Andy 2026-12-14: a sign-up phone must be a valid US or Canadian number.
    if (phone && !isValidUsOrCanadaPhone(phone)) {
      return res.status(400).json({ message: 'Enter a valid US or Canadian phone number' })
    }

    const existing = await SiteUserModel.findOne({ email: email.toLowerCase() })
    if (existing) {
      return res.status(409).json({ message: 'Email already registered' })
    }

    const user = await SiteUserModel.create({
      email: email.toLowerCase(),
      name: name || undefined,
      phone: phone || undefined,
      ...(password ? { passwordHash: await hashSitePassword(password), passwordChangedAt: new Date() } : {}),
    })

    try {
      await repliersClientsService.provisionForUser(toSiteUserRecord(user))
    } catch (err) {
      logger.error(
        { err, data: { userId: user.id } },
        '[auth.register]: Repliers provisioning threw; continuing',
      )
    }

    res.json({
      token: signSiteUserToken(user),
      user: publicSiteUser(user),
    })
  } catch (err) {
    next(err)
  }
}

router.get('/:provider/url', validateProvider, async (req, res, next) => {
  try {
    const provider = (req as Request & { provider?: string }).provider!
    const url = await oauthService.url(provider as any)
    res.json({ url })
  } catch (err) {
    next(err)
  }
})

router.post('/:provider/cb', validateProvider, async (req, res, next) => {
  try {
    const provider = (req as Request & { provider?: string }).provider!
    const { token, profile } = await oauthService.callback(provider as any, req)
    res.json({ token, profile })
  } catch (err) {
    next(err)
  }
})

router.post('/login', loginRateLimit, async (req, res, next) => {
  try {
    const { error, value } = userLoginSchema.validate(req.body)
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    const maybeCode = await authService.login(value)
    res.json({ result: true, ...maybeCode })
  } catch (err) {
    next(err)
  }
})

router.post('/otp', async (req, res, next) => {
  try {
    const { error, value } = userOtpSchema.validate(req.body)
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    const { token, profile } = await authService.useOtp(value)
    res.json({ token, profile })
  } catch (err) {
    next(err)
  }
})

router.post('/refresh', requireAuth, async (req, res, next) => {
  try {
    const { token } = await authService.refresh(req.user!)
    res.json({ token })
  } catch (err) {
    next(err)
  }
})

router.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await authService.logout(req.user!.jti!, req.user!.exp!)
    res.json({ result: true })
  } catch (err) {
    next(err)
  }
})

router.post('/signup', registerRateLimit, async (req, res, next) => {
  try {
    const { error, value } = userSignupSchema.validate({
      ...req.body,
      referer: req.headers.referer,
    })
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    const maybeCode = await authService.signup(value)
    res.json({ result: true, ...maybeCode })
  } catch (err) {
    next(err)
  }
})

router.post('/repliers-token', async (req, res, next) => {
  try {
    const { error, value } = authRepliersTokenSchema.validate(req.body)
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    const result = await authService.useRepliersToken(value)
    res.json({ result })
  } catch (err) {
    next(err)
  }
})

router.post('/embed', async (req, res, next) => {
  try {
    const { error, value } = authEmbedSchema.validate(req.body)
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    const result = await authService.embedLogin(value)
    res.json({ result })
  } catch (err) {
    next(err)
  }
})

/**
 * Item 29 step-1 recognition. Returns only `exists` — the one bit step 1
 * needs to pick sign-in vs create-account. Phone status is deliberately
 * not exposed to unauthenticated callers; the client reads it from the
 * authenticated profile after sign-in (S-41).
 */
router.post('/check-email', loginRateLimit, async (req, res, next) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    if (!email || !email.includes('@')) {
      return res.status(400).json({ message: 'Enter a valid email address' })
    }
    const user = await SiteUserModel.findOne({ email }).select('_id passwordHash').lean()
    // hasPassword: a returning account made without one (Google or the
    // no-password sign-up) gets an emailed link instead of a password box.
    res.json({ exists: Boolean(user), hasPassword: Boolean(user?.passwordHash) })
  } catch (err) {
    next(err)
  }
})

/**
 * Shared find-or-create for verified social identities. New social users
 * have no phone — the client must run step 2, and the server-checked phone
 * gate catches anyone who skips it.
 */
async function findOrCreateSocialUser(
  provider: 'google' | 'facebook',
  email: string,
  name: string,
): Promise<{ user: InstanceType<typeof SiteUserModel>; created: boolean }> {
  let user = await SiteUserModel.findOne({ email })
  let created = false
  if (!user) {
    user = await SiteUserModel.create({
      email,
      name: name || undefined,
      authProvider: provider,
    })
    created = true
    try {
      await repliersClientsService.provisionForUser(toSiteUserRecord(user))
    } catch (err) {
      logger.error({ err, data: { userId: user.id } }, '[auth.social]: Repliers provisioning threw; continuing')
    }
  } else if (name && !user.name) {
    user.name = name
    await user.save()
  }
  return { user, created }
}

/**
 * Google sign-in (item 29 step 1). The browser completes the Google flow
 * entirely on the FRONTEND origin (GIS button / One Tap — the user is never
 * redirected to the backend) and POSTs the raw Google ID token here. The
 * BACKEND verifies it against Google's published signing keys (signature,
 * issuer, audience, expiry), finds or creates the site user (no password),
 * and returns a site JWT.
 */
async function googleSignIn(req: Request, res: Response, next: NextFunction) {
  try {
    const idToken = typeof req.body?.token === 'string' ? req.body.token.trim() : ''
    if (!idToken) {
      return res.status(400).json({ message: 'Google credential is required' })
    }

    let identity
    try {
      identity = await verifyGoogleIdToken(idToken, config.auth.oauth.google.client_id)
    } catch (err) {
      logger.warn({ err }, '[auth.social.google] ID token verification failed')
      return res.status(401).json({ message: 'Google sign-in could not be verified. Please try again.' })
    }

    if (!identity.emailVerified) {
      return res.status(400).json({
        message: 'Your Google account email is not verified — please continue with email instead.',
      })
    }

    const name = cleanPersonName(
      identity.name?.trim() ||
        [identity.givenName, identity.familyName].filter(Boolean).join(' ').trim(),
    )

    const { user, created } = await findOrCreateSocialUser('google', identity.email, name)
    // SureSend return visit — only for existing accounts (new social signups
    // are handled by the registration lead flow, not a "return").
    if (!created) void recordReturnVisit(user.id, 'google')
    void touchSiteUserActivity(user.id)
    res.json({ token: signSiteUserToken(user, { emailVerified: true }), user: publicSiteUser(user) })
  } catch (err) {
    next(err)
  }
}
router.post('/social/google', loginRateLimit, (req, res, next) => void googleSignIn(req, res, next))

/**
 * Facebook sign-in (item 29 step 1). No Facebook button is shipped yet —
 * until one is, the frontend API route that calls this must verify the
 * provider token first and forward only trusted claims here.
 */
async function facebookSignIn(req: Request, res: Response, next: NextFunction) {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    if (!email || !email.includes('@')) {
      return res.status(400).json({ message: 'A verified email is required' })
    }
    const { user, created } = await findOrCreateSocialUser('facebook', email, name)
    if (!created) void recordReturnVisit(user.id, 'facebook')
    void touchSiteUserActivity(user.id)
    res.json({ token: signSiteUserToken(user), user: publicSiteUser(user) })
  } catch (err) {
    next(err)
  }
}
router.post('/social/facebook', loginRateLimit, (req, res, next) => void facebookSignIn(req, res, next))

router.post('/register', blockSpamCountries(), registerRateLimit, registerSiteUser)
router.post('/site-signup', blockSpamCountries(), registerRateLimit, registerSiteUser)

router.post('/site-login', loginRateLimit, async (req, res, next) => {
  try {
    const { email, password } = req.body as { email?: string; password?: string }
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' })
    }

    const user = await SiteUserModel.findOne({ email: email.toLowerCase() })
    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' })
    }

    // Like Sierra (Andy 2026-12-14): the phone number on the account works as
    // the password, so sign-ups made without a password can sign back in.
    const passwordValid =
      (user.passwordHash ? await verifySitePassword(password, user.passwordHash) : false) ||
      phoneMatchesPassword(user.phone, password)

    if (passwordValid && user.passwordHash?.startsWith('$2')) {
      // Legacy bcrypt hash from the old frontend auth system — verify and migrate to scrypt
      const newSalt = crypto.randomBytes(16).toString('hex')
      const derived = (await scryptAsync(password, newSalt, 64)) as Buffer
      user.passwordHash = `${newSalt}:${derived.toString('hex')}`
      await user.save()
    }

    if (!passwordValid) {
      return res.status(401).json({ message: 'Invalid credentials' })
    }

    // SureSend return visit: event + tag + agent call task (24h dedupe).
    void recordReturnVisit(user.id, 'password')
    void touchSiteUserActivity(user.id)

    res.json({
      token: signSiteUserToken(user),
      user: publicSiteUser(user),
    })
  } catch (err) {
    next(err)
  }
})

/**
 * Emailed one-click sign-in link (Sierra-style). Always answers the same way,
 * so it never says whether an email has an account.
 */
router.post('/site-login-link', loginRateLimit, async (req, res, next) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    if (!email || !email.includes('@')) {
      return res.status(400).json({ message: 'Enter a valid email address' })
    }
    const user = await SiteUserModel.findOne({ email })
    if (user) {
      const siteName = backendTenant.brand.siteName
      const { url } = await magicLinkService.generate({
        userId: String(user._id),
        purpose: 'login_link',
        destinationPath: isSafeSitePath(req.body?.destinationPath) ? req.body.destinationPath : '/',
        ttlDays: 1,
      })
      try {
        await sendgridService.send({
          to: { email: user.email, name: user.name },
          fromName: siteName,
          replyTo: backendTenant.contact.notificationsEmail,
          signInLinks: false,
          subject: `Your ${siteName} sign-in link`,
          text: `Click to sign in to ${siteName}: ${url}\n\nThis link works for 24 hours. If you didn't ask for it, you can ignore this email.`,
          html: noteEmail({
            headline: `Sign in to ${siteName}`,
            paragraphs: ['Tap the button to sign in. No password needed.'],
            button: { label: 'Sign me in', url },
            after: ["This link works for 24 hours. If you didn't ask for it, you can ignore this email."],
          }),
        })
      } catch (err) {
        logger.error({ err }, '[site-login-link] failed to send sign-in email')
      }
    }
    res.json({ message: 'If an account exists for that email, we sent a sign-in link.' })
  } catch (err) {
    next(err)
  }
})

const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000

function hashResetToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}

async function hashSitePassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = (await scryptAsync(password, salt, 64)) as Buffer
  return `${salt}:${derived.toString('hex')}`
}

router.post('/site-forgot-password', loginRateLimit, async (req, res, next) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    if (!email || !email.includes('@')) {
      return res.status(400).json({ message: 'Enter a valid email address' })
    }

    const user = await SiteUserModel.findOne({ email })
    if (user) {
      const token = crypto.randomBytes(32).toString('hex')
      user.passwordResetTokenHash = hashResetToken(token)
      user.passwordResetExpires = new Date(Date.now() + PASSWORD_RESET_TTL_MS)
      await user.save()

      const siteName = backendTenant.brand.siteName
      const resetUrl = `${backendTenant.brand.siteUrl}/reset-password?token=${encodeURIComponent(token)}`
      try {
        await sendgridService.send({
          to: { email: user.email, name: user.name },
          fromName: siteName,
          replyTo: backendTenant.contact.notificationsEmail,
          signInLinks: false,
          subject: `Reset your ${siteName} password`,
          text: `We received a request to reset the password for your ${siteName} account.\n\nReset your password: ${resetUrl}\n\nThis link expires in 1 hour. If you didn't ask for this, you can ignore this email.`,
          html: noteEmail({
            headline: 'Reset your password',
            paragraphs: [`We received a request to reset the password for your ${siteName} account.`],
            button: { label: 'Reset my password', url: resetUrl },
            after: ["This link expires in 1 hour. If you didn't ask for this, you can ignore this email."],
          }),
        })
      } catch (err) {
        logger.error({ err }, '[site-forgot-password] failed to send reset email')
      }
    }

    res.json({
      message: 'If an account exists for that email, we sent a link to reset your password.',
    })
  } catch (err) {
    next(err)
  }
})

router.post('/site-reset-password', loginRateLimit, async (req, res, next) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : ''
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    if (!token) {
      return res.status(400).json({ message: 'This reset link is invalid or has expired.' })
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' })
    }

    const user = await SiteUserModel.findOne({
      passwordResetTokenHash: hashResetToken(token),
      passwordResetExpires: { $gt: new Date() },
    })
    if (!user) {
      return res.status(400).json({ message: 'This reset link is invalid or has expired.' })
    }

    await SiteUserModel.updateOne(
      { _id: user._id },
      {
        $set: {
          passwordHash: await hashSitePassword(password),
          passwordChangedAt: new Date(),
        },
        $unset: { passwordResetTokenHash: 1, passwordResetExpires: 1 },
      },
    )
    await magicLinkService.invalidateAllForUser(String(user._id), 'password-reset')

    res.json({ message: 'Your password has been updated. You can sign in now.' })
  } catch (err) {
    next(err)
  }
})

router.get('/site-user/me', requireAuth, async (req, res, next) => {
  try {
    if (req.user?.role !== 'site_user') {
      return res.status(403).json({ message: 'Not a site user' })
    }
    const user = await SiteUserModel.findById(req.user.userId)
    if (!user) {
      return res.status(404).json({ message: 'User not found' })
    }
    res.json({
      ...publicSiteUser(user),
      favorites: user.favorites || [],
      search_history: user.searchHistory || [],
      created_at: user.createdAt,
    })
  } catch (err) {
    next(err)
  }
})

/**
 * POST /auth/site-user/browse-link  { visitorId }
 * Ties this browser's anonymous browsing (before and after sign-up) to the
 * signed-in lead, then refreshes their auto-search in the background.
 */
router.post('/site-user/browse-link', requireAuth, async (req, res, next) => {
  try {
    if (req.user?.role !== 'site_user') {
      return res.status(403).json({ message: 'Not a site user' })
    }
    const visitorId = (req.body as { visitorId?: unknown } | undefined)?.visitorId
    if (!isValidVisitorId(visitorId)) {
      return res.status(400).json({ message: 'Invalid visitor id' })
    }
    const userId = String(req.user.userId)
    const linked = await linkVisitorToUser(userId, visitorId)
    if (linked) {
      void refreshAutoSearch(userId).catch((err) =>
        logger.warn({ err }, '[auto-search] refresh after link failed'),
      )
    }
    res.json({ ok: true, linked })
  } catch (err) {
    next(err)
  }
})

router.patch('/site-user/me', requireAuth, async (req, res, next) => {
  try {
    if (req.user?.role !== 'site_user') {
      return res.status(403).json({ message: 'Not a site user' })
    }
    const { name, email, phone, contactPreference, password } = req.body as {
      name?: string
      email?: string
      phone?: string
      contactPreference?: string
      password?: string
    }

    const updates: Record<string, unknown> = {}
    if (name !== undefined) updates['name'] = name
    if (email !== undefined) updates['email'] = email.toLowerCase()
    if (phone !== undefined) {
      // Item 29: a phone step may complete the account, never blank it out.
      if (typeof phone !== 'string' || !isValidUsOrCanadaPhone(phone)) {
        return res.status(400).json({ message: 'Enter a valid US or Canadian phone number' })
      }
      updates['phone'] = phone.trim()
    }
    if (contactPreference !== undefined) {
      if (contactPreference !== 'call' && contactPreference !== 'text') {
        return res.status(400).json({ message: 'contactPreference must be call or text' })
      }
      updates['contactPreference'] = contactPreference
    }
    let passwordChanged = false
    if (password) {
      const salt = crypto.randomBytes(16).toString('hex')
      const derived = (await scryptAsync(password, salt, 64)) as Buffer
      updates['passwordHash'] = `${salt}:${derived.toString('hex')}`
      updates['passwordChangedAt'] = new Date()
      passwordChanged = true
    }

    const user = await SiteUserModel.findByIdAndUpdate(
      req.user.userId,
      passwordChanged
        ? {
            $set: updates,
            $unset: { passwordResetTokenHash: 1, passwordResetExpires: 1 },
          }
        : { $set: updates },
      { returnDocument: 'after' },
    )
    if (!user) {
      return res.status(404).json({ message: 'User not found' })
    }

    if (passwordChanged) {
      await magicLinkService.invalidateAllForUser(String(req.user.userId), 'password-change')
    }

    res.json(publicSiteUser(user))
  } catch (err) {
    next(err)
  }
})

router.delete('/site-user/me', requireAuth, async (req, res, next) => {
  try {
    if (req.user?.role !== 'site_user') {
      return res.status(403).json({ message: 'Not a site user' })
    }
    await SiteUserModel.deleteOne({ _id: String(req.user.userId) })
    res.json({ result: true })
  } catch (err) {
    next(err)
  }
})

// Site Mongo dual-write removed — saved searches are Repliers-native only
// (frontend APISaveSearch → /searches). Keep 410 so stale clients fail loudly.
const siteSavedSearchGone = (_req: Request, res: Response) => {
  res.status(410).json({
    message:
      'Site saved-search store removed. Use Repliers /searches via APISaveSearch.',
  })
}
router.get('/site-saved-searches', requireAuth, siteSavedSearchGone)
router.post('/site-saved-searches', requireAuth, siteSavedSearchGone)
router.patch('/site-saved-searches/:id', requireAuth, siteSavedSearchGone)
router.delete('/site-saved-searches/:id', requireAuth, siteSavedSearchGone)

router.get('/site-favorites', requireAuth, async (req, res, next) => {
  try {
    if (req.user?.role !== 'site_user') {
      return res.status(403).json({ message: 'Not a site user' })
    }
    const user = await SiteUserModel.findById(req.user.userId)
    res.json({ favorites: user?.favorites || [] })
  } catch (err) {
    next(err)
  }
})

router.post('/site-favorites', requireAuth, async (req, res, next) => {
  try {
    if (req.user?.role !== 'site_user') {
      return res.status(403).json({ message: 'Not a site user' })
    }
    // Item 29: saved favorites require a complete account (phone on file),
    // checked on the server so it cannot be skipped client-side.
    const account = await SiteUserModel.findById(req.user.userId).select('phone').lean()
    if (!account?.phone) {
      return res.status(403).json({ message: 'A phone number is required to save favorites', code: 'PHONE_REQUIRED' })
    }
    const { mlsNumber, address, price, boardId } = req.body as {
      mlsNumber?: string
      address?: string
      price?: number
      boardId?: number
    }
    if (!mlsNumber) {
      return res.status(400).json({ message: 'mlsNumber is required' })
    }
    const user = await SiteUserModel.findById(req.user.userId)
    if (!user) {
      return res.status(404).json({ message: 'User not found' })
    }
    const favorites = [...(user.favorites || [])] as Array<Record<string, unknown>>
    if (favorites.some((f) => f['mlsNumber'] === mlsNumber)) {
      return res.json({ favorites })
    }

    // Mirror to Repliers so the listing appears in the Repliers favorites list
    // and participates in notification matching.
    let repliersId: number | undefined
    if (user.repliersClientId) {
      try {
        await favoritesService.add({
          clientId: user.repliersClientId,
          mlsNumber,
          boardId,
        })
        // Fetch back to get the favoriteId Repliers assigned.
        const rplFavs = await favoritesService.get(user.repliersClientId)
        const match = rplFavs.favorites.find(
          (f) => (f['mlsNumber'] as string | undefined) === mlsNumber,
        )
        repliersId = match?.favoriteId
      } catch (rplErr) {
        logger.error(
          { err: rplErr, data: { mlsNumber, userId: String(user._id) } },
          '[auth.site-favorites] Repliers favorites mirror failed; local record saved',
        )
      }
    }

    favorites.push({
      mlsNumber,
      address,
      price,
      boardId,
      savedAt: new Date().toISOString(),
      ...(repliersId !== undefined ? { repliersId } : {}),
    })
    user.favorites = favorites
    await user.save()

    // SureSend saved_property: every heart/star on the site funnels through
    // this route, so one server-side event covers all of them (ad-blocker
    // proof). Only fires on a genuine add — the dedupe branch above returns
    // early for repeat saves.
    void trackLeadActivitySafe(
      buildFavoriteActivity({
        email: user.email,
        mlsNumber,
        address,
        price,
      }),
    )

    // Zillow-parity: a favorite after ≥14 quiet days tags "Reengaged Buyer".
    void (async () => {
      await evaluateFavoriteRules({
        userId: String(user._id),
        email: user.email,
        mlsNumber,
        previousActivityAt: user.lastActivityAt ?? null,
      })
      await touchSiteUserActivity(String(user._id))
    })().catch((err) =>
      logger.error({ err, data: { mlsNumber } }, '[auth.site-favorites] favorite rules failed'),
    )

    res.json({ favorites })
  } catch (err) {
    next(err)
  }
})

// A private note on a saved home ("loved the yard, roof is old"). Linked
// co-buyers see it next to the home.
router.patch('/site-favorites/:mlsNumber', requireAuth, async (req, res, next) => {
  try {
    if (req.user?.role !== 'site_user') {
      return res.status(403).json({ message: 'Not a site user' })
    }
    const note = sanitizeNote((req.body as { note?: unknown })?.note)
    if (note === null) {
      return res.status(400).json({ message: 'note must be a string' })
    }
    const user = await SiteUserModel.findById(req.user.userId)
    if (!user) {
      return res.status(404).json({ message: 'User not found' })
    }
    const favorites = [...(user.favorites || [])] as Array<Record<string, unknown>>
    const index = favorites.findIndex((f) => f['mlsNumber'] === req.params.mlsNumber)
    if (index === -1) {
      return res.status(404).json({ message: 'Save this home first, then add a note' })
    }
    const updated = { ...favorites[index] }
    if (note) updated['note'] = note
    else delete updated['note']
    favorites[index] = updated
    user.favorites = favorites
    user.markModified('favorites')
    await user.save()
    res.json({ favorites })
  } catch (err) {
    next(err)
  }
})

/**
 * POST /site-user/listing-alert  { mlsNumber }
 * The sign-up popup's listing-alert offer: an instant new-listing search for
 * homes like this one (same city and type, price within 20%). Idempotent:
 * the same criteria returns the existing search. Needs a complete account.
 */
router.post('/site-user/listing-alert', requireAuth, async (req, res, next) => {
  try {
    if (req.user?.role !== 'site_user') {
      return res.status(403).json({ message: 'Not a site user' })
    }
    const mlsNumber = String((req.body as { mlsNumber?: unknown })?.mlsNumber || '').trim()
    if (!mlsNumber) return res.status(400).json({ message: 'mlsNumber is required' })
    const user = await SiteUserModel.findById(req.user.userId).select('email phone').lean()
    if (!user?.phone) {
      return res.status(403).json({ message: 'A phone number is required', code: 'PHONE_REQUIRED' })
    }
    const listing = await fetchListing((q) => listingsService.search(q), mlsNumber)
    const built = listing ? listingAlertFilters(listing) : null
    if (!built) return res.status(404).json({ message: 'Listing not found' })
    const search = await siteSavedSearchDigestService.create({
      email: user.email,
      userId: String(user._id),
      name: built.name,
      filters: built.filters,
      alertFrequency: 'instant',
    })
    res.json({ search })
  } catch (err) {
    next(err)
  }
})

/**
 * GET /site-user/sold-alerts: the areas this buyer gets sold-home emails for.
 * POST /site-user/sold-alerts  { kind: 'city', city } | { kind: 'zip', zip }
 *   | { kind: 'neighborhood', citySlug, slug }
 * "Email me when homes here sell". Idempotent per area; neighborhoods must be
 * approved pages. Needs a complete account (phone), like listing-alert.
 */
router.get('/site-user/sold-alerts', requireAuth, async (req, res, next) => {
  try {
    if (req.user?.role !== 'site_user') {
      return res.status(403).json({ message: 'Not a site user' })
    }
    const user = await SiteUserModel.findById(req.user.userId).select('soldAlerts soldAlertsOff').lean()
    const alerts = ((user?.soldAlerts || []) as { key: string; label: string }[]).map((a) => ({ key: a.key, label: a.label }))
    res.json({ alerts: user?.soldAlertsOff ? [] : alerts })
  } catch (err) {
    next(err)
  }
})

router.post('/site-user/sold-alerts', requireAuth, async (req, res, next) => {
  try {
    if (req.user?.role !== 'site_user') {
      return res.status(403).json({ message: 'Not a site user' })
    }
    const area = parseSoldAlertArea(req.body)
    if (!area) return res.status(400).json({ message: 'A city, ZIP or neighborhood is required' })
    const user = await SiteUserModel.findById(req.user.userId).select('phone').lean()
    if (!user?.phone) {
      return res.status(403).json({ message: 'A phone number is required', code: 'PHONE_REQUIRED' })
    }
    let label = area.kind === 'zip' ? [area.city, area.zip].filter(Boolean).join(' ') : String(area.city)
    if (area.kind === 'neighborhood') {
      const page = await NeighborhoodPageModel.findOne({ citySlug: area.citySlug, slug: area.slug, status: 'approved' })
        .select('name')
        .lean()
      if (!page) return res.status(404).json({ message: 'Neighborhood not found' })
      label = page.name
    }
    const alerts = await addSoldAlert(String(user._id), { ...area, label })
    res.json({ alerts: (alerts as { key: string; label: string }[]).map((a) => ({ key: a.key, label: a.label })) })
  } catch (err) {
    next(err)
  }
})

router.delete('/site-favorites/:mlsNumber', requireAuth, async (req, res, next) => {
  try {
    if (req.user?.role !== 'site_user') {
      return res.status(403).json({ message: 'Not a site user' })
    }
    const user = await SiteUserModel.findById(req.user.userId)
    if (!user) {
      return res.status(404).json({ message: 'User not found' })
    }

    const allFavorites = (user.favorites || []) as Array<Record<string, unknown>>
    const target = allFavorites.find((f) => f['mlsNumber'] === req.params.mlsNumber)

    // Mirror deletion to Repliers if we stored a favoriteId.
    if (target && user.repliersClientId) {
      const repliersId = target['repliersId'] as number | undefined
      if (repliersId) {
        try {
          await favoritesService.delete(user.repliersClientId, repliersId)
        } catch (rplErr) {
          logger.error(
            { err: rplErr, data: { repliersId, mlsNumber: req.params.mlsNumber } },
            '[auth.site-favorites] Repliers favorites delete failed; removing local record anyway',
          )
        }
      }
    }

    const favorites = allFavorites.filter((f) => f['mlsNumber'] !== req.params.mlsNumber)
    user.favorites = favorites
    await user.save()
    res.json({ favorites })
  } catch (err) {
    next(err)
  }
})

router.post('/site-search-history', requireAuth, async (req, res, next) => {
  try {
    if (req.user?.role !== 'site_user') {
      return res.status(403).json({ message: 'Not a site user' })
    }
    const { filters, label } = req.body as {
      filters?: Record<string, unknown>
      label?: string
    }
    if (!filters) {
      return res.status(400).json({ message: 'Filters are required' })
    }
    const user = await SiteUserModel.findById(req.user.userId)
    if (!user) {
      return res.status(404).json({ message: 'User not found' })
    }
    const history = [
      ...(user.searchHistory || []),
    ] as Array<Record<string, unknown>>
    const timestamp = new Date().toISOString()
    const mlsNumber =
      typeof filters['mlsNumber'] === 'string' ? filters['mlsNumber'] : null
    const isPropertyView = filters['type'] === 'property_view' && Boolean(mlsNumber)

    // Property views: keep one entry per MLS (most recent first).
    if (isPropertyView && mlsNumber) {
      const next = history.filter((entry) => {
        const f = (entry['filters'] || {}) as Record<string, unknown>
        return !(f['type'] === 'property_view' && f['mlsNumber'] === mlsNumber)
      })
      next.unshift({
        filters: { mlsNumber, type: 'property_view' },
        label,
        timestamp,
      })
      if (next.length > 50) next.length = 50
      user.searchHistory = next
      await user.save()
      void markLeadActivity(user.email, { type: 'Viewed a home' })

      const zip = typeof filters['zip'] === 'string' && filters['zip'].trim()
        ? filters['zip'].trim()
        : undefined
      const forRent = filters['forRent'] === true
      const condition = ['excellent', 'above average', 'average', 'below average', 'poor'].includes(
        String(filters['condition']),
      )
        ? String(filters['condition'])
        : undefined

      // View pipeline (fire-and-forget, order matters — rules read the event
      // log this writes):
      //  1. Ruuster viewsToday parity: append to lead_view_events and alert
      //     ("Hot Lead: Repeat Viewer" tag + note) at 3+ views in a day.
      //  2. Zillow-parity rule tags (Reengaged Buyer / Specific Home
      //     Interest / Browsing New Area / Viewing Rentals).
      //  3. Touch lastActivityAt (reengagement baseline).
      void (async () => {
        await recordListingView({
          userId: String(user._id),
          email: user.email,
          mlsNumber,
          ...(label ? { label } : {}),
          ...(zip ? { zip } : {}),
          ...(condition ? { condition } : {}),
          forRent,
        })
        await evaluateViewRules({
          userId: String(user._id),
          email: user.email,
          mlsNumber,
          ...(zip ? { zip } : {}),
          ...(condition ? { condition } : {}),
          forRent,
          ...(label ? { label } : {}),
          previousActivityAt: user.lastActivityAt ?? null,
        })
        await touchSiteUserActivity(String(user._id))
      })().catch((err) =>
        logger.error({ err, data: { mlsNumber } }, '[auth.site-search-history] view pipeline failed'),
      )

      return res.json({ search_history: next })
    }

    // Searches (type 'search', sent by the search page): one entry per URL,
    // most recent first, so map pans and re-runs don't flood history.
    const isSearch = filters['type'] === 'search' && typeof filters['url'] === 'string'
    const top = (history[0]?.['filters'] || {}) as Record<string, unknown>
    const isRepeat = isSearch && top['type'] === 'search' && top['url'] === filters['url']
    const kept = isSearch
      ? history.filter((entry) => {
          const f = (entry['filters'] || {}) as Record<string, unknown>
          return !(f['type'] === 'search' && f['url'] === filters['url'])
        })
      : history
    kept.unshift({ filters, label, timestamp })
    if (kept.length > 50) kept.length = 50
    user.searchHistory = kept
    await user.save()
    if (isSearch) void markLeadActivity(user.email, { type: 'Searched homes' })
    if (isSearch && !isRepeat) {
      void trackLeadActivitySafe(buildSearchActivity({ email: user.email, filters, label }))
    }
    res.json({ search_history: kept })
  } catch (err) {
    next(err)
  }
})

router.get('/site-search-history', requireAuth, async (req, res, next) => {
  try {
    if (req.user?.role !== 'site_user') {
      return res.status(403).json({ message: 'Not a site user' })
    }
    const user = await SiteUserModel.findById(req.user.userId)
    res.json({ search_history: user?.searchHistory || [] })
  } catch (err) {
    next(err)
  }
})

router.post('/admin-login', loginRateLimit, async (req, res, next) => {
  try {
    const { email, password } = req.body as { email?: string; password?: string }
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' })
    }

    const user = await AdminUserModel.findOne({ email: email.toLowerCase() })
    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' })
    }

    const parts = user.passwordHash.split(':')
    const salt = parts[0] as string
    const storedHash = parts[1] as string
    const derived = (await scryptAsync(password, salt, 64)) as Buffer
    if (derived.toString('hex') !== storedHash) {
      return res.status(401).json({ message: 'Invalid credentials' })
    }

    const org = await OrganizationModel.findOne({ slug: 'default' })
    const orgId = org?.id || org?._id

    const token = jwt.sign(
      {
        email: user.email,
        sub: user.id,
        role: UserRole.Admin,
        orgId,
      },
      jwtKeys.private,
      {
        algorithm: 'RS256',
        expiresIn: '7d',
        issuer: process.env['JWT_ISSUER'] || 'http://repliers-proxy',
        jwtid: crypto.randomUUID(),
      },
    )

    res.json({
      token,
      profile: {
        id: user.id,
        email: user.email,
        fname: user.firstName,
        lname: user.lastName,
        role: user.role,
      },
    })
  } catch (err) {
    next(err)
  }
})

router.post('/magic-link/redeem', magicLinkRateLimit, async (req, res, next) => {
  try {
    const { token, next: nextPath } = req.body as { token?: string; next?: string }
    if (!token) {
      return res.status(400).json({ message: 'token is required' })
    }
    const result = await magicLinkService.redeem(token, nextPath)
    if (!result) {
      return res.status(410).json({ error: 'invalid-or-expired-token' })
    }
    const user = await SiteUserModel.findById(result.userId)
    if (!user) {
      return res.status(404).json({ error: 'user-not-found' })
    }
    // SureSend return visit — every redeemed magic link is an existing
    // account holder returning (24h dedupe applies).
    void recordReturnVisit(user.id, 'magic-link')
    void touchSiteUserActivity(user.id)
    res.json({
      token: signSiteUserToken(user, { emailVerified: true }),
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        phone: user.phone,
      },
      destinationPath: result.destinationPath,
      purpose: result.purpose,
    })
  } catch (err) {
    next(err)
  }
})

router.post('/admin/repliers-backfill', requireAdminApi, async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query['limit']) || 50, 500)
    const result = await repliersClientsService.backfillMissing(limit)
    res.json(result)
  } catch (err) {
    next(err)
  }
})

export default router
