import crypto from 'node:crypto';
import { promisify } from 'node:util';
import bcryptjs from 'bcryptjs';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { authEmbedSchema, authRepliersTokenSchema, userLoginSchema, userOtpSchema, userSignupSchema, } from '../validate/auth.js';
import { oauthUrlSchema } from '../validate/oauth.js';
import { UserRole } from '../constants.js';
import config from '../config.js';
import { verifyGoogleIdToken } from '../services/oauth/googleIdToken.js';
import { requireAuth, requireAdminApi, jwtKeys } from '../middleware/auth.js';
import { loginRateLimit, registerRateLimit, magicLinkRateLimit } from '../middleware/rateLimit.js';
import { toSiteUserRecord } from '../services/repliersClients.js';
import { AdminUserModel } from '../models/AdminUser.js';
import { OrganizationModel } from '../models/Organization.js';
import { tenant as backendTenant } from '../config/tenant.config.js';
import { SiteUserModel } from '../models/SiteUser.js';
import { authService, oauthService, magicLinkService, repliersClientsService, favoritesService, sendgridService, logger, } from '../services/instances.js';
import { recordReturnVisit } from '../services/returnVisit.js';
import { evaluateFavoriteRules, evaluateViewRules, touchSiteUserActivity, } from '../services/leadTags.js';
import { recordListingView } from '../services/repeatView.js';
import { buildFavoriteActivity } from '../services/favoriteActivity.js';
import { trackLeadActivitySafe } from '../services/leadActivity.js';
const scryptAsync = promisify(crypto.scrypt);
const router = Router();
function validateProvider(req, res, next) {
    const { error, value } = oauthUrlSchema.validate({ provider: req.params.provider });
    if (error) {
        res.status(400).json({ message: error.message });
        return;
    }
    ;
    req.provider = value.provider;
    next();
}
function siteUserJwtPayload(user) {
    return {
        email: user.email,
        sub: String(user._id),
        role: 'site_user',
        userId: String(user._id),
    };
}
/** Public site-user shape. `isCompleteAccount` is true only with a phone (item 29). */
function publicSiteUser(user) {
    return {
        id: String(user.id ?? user._id ?? ''),
        email: user.email,
        name: user.name,
        phone: user.phone,
        contactPreference: user.contactPreference,
        hasPhone: Boolean(user.phone),
        isCompleteAccount: Boolean(user.phone),
    };
}
function signSiteUserToken(user) {
    return jwt.sign(siteUserJwtPayload(user), jwtKeys.private, {
        algorithm: 'RS256',
        expiresIn: '30d',
        issuer: process.env['JWT_ISSUER'] || 'http://repliers-proxy',
        jwtid: crypto.randomUUID(),
    });
}
async function verifySitePassword(password, passwordHash) {
    if (passwordHash.startsWith('$2')) {
        return bcryptjs.compare(password, passwordHash);
    }
    const [salt, storedHash] = passwordHash.split(':');
    if (!salt || !storedHash)
        return false;
    const derived = (await scryptAsync(password, salt, 64));
    const actual = Buffer.from(derived.toString('hex'));
    const expected = Buffer.from(storedHash);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
async function registerSiteUser(req, res, next) {
    try {
        const { email, password, name, phone } = req.body;
        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }
        const existing = await SiteUserModel.findOne({ email: email.toLowerCase() });
        if (existing) {
            return res.status(409).json({ message: 'Email already registered' });
        }
        const salt = crypto.randomBytes(16).toString('hex');
        const derived = (await scryptAsync(password, salt, 64));
        const passwordHash = `${salt}:${derived.toString('hex')}`;
        const user = await SiteUserModel.create({
            email: email.toLowerCase(),
            name: name || undefined,
            phone: phone || undefined,
            passwordHash,
            passwordChangedAt: new Date(),
        });
        try {
            await repliersClientsService.provisionForUser(toSiteUserRecord(user));
        }
        catch (err) {
            logger.error({ err, data: { userId: user.id } }, '[auth.register]: Repliers provisioning threw; continuing');
        }
        res.json({
            token: signSiteUserToken(user),
            user: publicSiteUser(user),
        });
    }
    catch (err) {
        next(err);
    }
}
router.get('/:provider/url', validateProvider, async (req, res, next) => {
    try {
        const provider = req.provider;
        const url = await oauthService.url(provider);
        res.json({ url });
    }
    catch (err) {
        next(err);
    }
});
router.post('/:provider/cb', validateProvider, async (req, res, next) => {
    try {
        const provider = req.provider;
        const { token, profile } = await oauthService.callback(provider, req);
        res.json({ token, profile });
    }
    catch (err) {
        next(err);
    }
});
router.post('/login', loginRateLimit, async (req, res, next) => {
    try {
        const { error, value } = userLoginSchema.validate(req.body);
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        const maybeCode = await authService.login(value);
        res.json({ result: true, ...maybeCode });
    }
    catch (err) {
        next(err);
    }
});
router.post('/otp', async (req, res, next) => {
    try {
        const { error, value } = userOtpSchema.validate(req.body);
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        const { token, profile } = await authService.useOtp(value);
        res.json({ token, profile });
    }
    catch (err) {
        next(err);
    }
});
router.post('/refresh', requireAuth, async (req, res, next) => {
    try {
        const { token } = await authService.refresh(req.user);
        res.json({ token });
    }
    catch (err) {
        next(err);
    }
});
router.post('/logout', requireAuth, async (req, res, next) => {
    try {
        await authService.logout(req.user.jti, req.user.exp);
        res.json({ result: true });
    }
    catch (err) {
        next(err);
    }
});
router.post('/signup', registerRateLimit, async (req, res, next) => {
    try {
        const { error, value } = userSignupSchema.validate({
            ...req.body,
            referer: req.headers.referer,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        const maybeCode = await authService.signup(value);
        res.json({ result: true, ...maybeCode });
    }
    catch (err) {
        next(err);
    }
});
router.post('/repliers-token', async (req, res, next) => {
    try {
        const { error, value } = authRepliersTokenSchema.validate(req.body);
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        const result = await authService.useRepliersToken(value);
        res.json({ result });
    }
    catch (err) {
        next(err);
    }
});
router.post('/embed', async (req, res, next) => {
    try {
        const { error, value } = authEmbedSchema.validate(req.body);
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        const result = await authService.embedLogin(value);
        res.json({ result });
    }
    catch (err) {
        next(err);
    }
});
/**
 * Item 29 step-1 recognition. Returns only `exists` — the one bit step 1
 * needs to pick sign-in vs create-account. Phone status is deliberately
 * not exposed to unauthenticated callers; the client reads it from the
 * authenticated profile after sign-in (S-41).
 */
router.post('/check-email', loginRateLimit, async (req, res, next) => {
    try {
        const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        if (!email || !email.includes('@')) {
            return res.status(400).json({ message: 'Enter a valid email address' });
        }
        const user = await SiteUserModel.findOne({ email }).select('_id').lean();
        res.json({ exists: Boolean(user) });
    }
    catch (err) {
        next(err);
    }
});
/**
 * Shared find-or-create for verified social identities. New social users
 * have no phone — the client must run step 2, and the server-checked phone
 * gate catches anyone who skips it.
 */
async function findOrCreateSocialUser(provider, email, name) {
    let user = await SiteUserModel.findOne({ email });
    let created = false;
    if (!user) {
        user = await SiteUserModel.create({
            email,
            name: name || undefined,
            authProvider: provider,
        });
        created = true;
        try {
            await repliersClientsService.provisionForUser(toSiteUserRecord(user));
        }
        catch (err) {
            logger.error({ err, data: { userId: user.id } }, '[auth.social]: Repliers provisioning threw; continuing');
        }
    }
    else if (name && !user.name) {
        user.name = name;
        await user.save();
    }
    return { user, created };
}
/**
 * Google sign-in (item 29 step 1). The browser completes the Google flow
 * entirely on the FRONTEND origin (GIS button / One Tap — the user is never
 * redirected to the backend) and POSTs the raw Google ID token here. The
 * BACKEND verifies it against Google's published signing keys (signature,
 * issuer, audience, expiry), finds or creates the site user (no password),
 * and returns a site JWT.
 */
async function googleSignIn(req, res, next) {
    try {
        const idToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
        if (!idToken) {
            return res.status(400).json({ message: 'Google credential is required' });
        }
        let identity;
        try {
            identity = await verifyGoogleIdToken(idToken, config.auth.oauth.google.client_id);
        }
        catch (err) {
            logger.warn({ err }, '[auth.social.google] ID token verification failed');
            return res.status(401).json({ message: 'Google sign-in could not be verified. Please try again.' });
        }
        if (!identity.emailVerified) {
            return res.status(400).json({
                message: 'Your Google account email is not verified — please continue with email instead.',
            });
        }
        const name = identity.name?.trim() ||
            [identity.givenName, identity.familyName].filter(Boolean).join(' ').trim();
        const { user, created } = await findOrCreateSocialUser('google', identity.email, name);
        // SureSend return visit — only for existing accounts (new social signups
        // are handled by the registration lead flow, not a "return").
        if (!created)
            void recordReturnVisit(user.id, 'google');
        void touchSiteUserActivity(user.id);
        res.json({ token: signSiteUserToken(user), user: publicSiteUser(user) });
    }
    catch (err) {
        next(err);
    }
}
router.post('/social/google', loginRateLimit, (req, res, next) => void googleSignIn(req, res, next));
/**
 * Facebook sign-in (item 29 step 1). No Facebook button is shipped yet —
 * until one is, the frontend API route that calls this must verify the
 * provider token first and forward only trusted claims here.
 */
async function facebookSignIn(req, res, next) {
    try {
        const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
        if (!email || !email.includes('@')) {
            return res.status(400).json({ message: 'A verified email is required' });
        }
        const { user, created } = await findOrCreateSocialUser('facebook', email, name);
        if (!created)
            void recordReturnVisit(user.id, 'facebook');
        void touchSiteUserActivity(user.id);
        res.json({ token: signSiteUserToken(user), user: publicSiteUser(user) });
    }
    catch (err) {
        next(err);
    }
}
router.post('/social/facebook', loginRateLimit, (req, res, next) => void facebookSignIn(req, res, next));
router.post('/register', registerRateLimit, registerSiteUser);
router.post('/site-signup', registerRateLimit, registerSiteUser);
router.post('/site-login', loginRateLimit, async (req, res, next) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }
        const user = await SiteUserModel.findOne({ email: email.toLowerCase() });
        if (!user?.passwordHash) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }
        const passwordValid = await verifySitePassword(password, user.passwordHash);
        if (passwordValid && user.passwordHash.startsWith('$2')) {
            // Legacy bcrypt hash from the old frontend auth system — verify and migrate to scrypt
            const newSalt = crypto.randomBytes(16).toString('hex');
            const derived = (await scryptAsync(password, newSalt, 64));
            user.passwordHash = `${newSalt}:${derived.toString('hex')}`;
            await user.save();
        }
        if (!passwordValid) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }
        // SureSend return visit: event + tag + agent call task (24h dedupe).
        void recordReturnVisit(user.id, 'password');
        void touchSiteUserActivity(user.id);
        res.json({
            token: signSiteUserToken(user),
            user: publicSiteUser(user),
        });
    }
    catch (err) {
        next(err);
    }
});
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
function hashResetToken(token) {
    return crypto.createHash('sha256').update(token).digest('hex');
}
async function hashSitePassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = (await scryptAsync(password, salt, 64));
    return `${salt}:${derived.toString('hex')}`;
}
router.post('/site-forgot-password', loginRateLimit, async (req, res, next) => {
    try {
        const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        if (!email || !email.includes('@')) {
            return res.status(400).json({ message: 'Enter a valid email address' });
        }
        const user = await SiteUserModel.findOne({ email });
        if (user) {
            const token = crypto.randomBytes(32).toString('hex');
            user.passwordResetTokenHash = hashResetToken(token);
            user.passwordResetExpires = new Date(Date.now() + PASSWORD_RESET_TTL_MS);
            await user.save();
            const siteName = backendTenant.brand.siteName;
            const resetUrl = `${backendTenant.brand.siteUrl}/reset-password?token=${encodeURIComponent(token)}`;
            try {
                await sendgridService.send({
                    to: { email: user.email, name: user.name },
                    fromName: siteName,
                    replyTo: backendTenant.contact.notificationsEmail,
                    subject: `Reset your ${siteName} password`,
                    text: `We received a request to reset the password for your ${siteName} account.\n\nReset your password: ${resetUrl}\n\nThis link expires in 1 hour. If you didn't ask for this, you can ignore this email.`,
                    html: `<p>We received a request to reset the password for your ${siteName} account.</p><p><a href="${resetUrl}">Reset your password</a></p><p>This link expires in 1 hour. If you didn't ask for this, you can ignore this email.</p>`,
                });
            }
            catch (err) {
                logger.error({ err }, '[site-forgot-password] failed to send reset email');
            }
        }
        res.json({
            message: 'If an account exists for that email, we sent a link to reset your password.',
        });
    }
    catch (err) {
        next(err);
    }
});
router.post('/site-reset-password', loginRateLimit, async (req, res, next) => {
    try {
        const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
        const password = typeof req.body?.password === 'string' ? req.body.password : '';
        if (!token) {
            return res.status(400).json({ message: 'This reset link is invalid or has expired.' });
        }
        if (password.length < 6) {
            return res.status(400).json({ message: 'Password must be at least 6 characters' });
        }
        const user = await SiteUserModel.findOne({
            passwordResetTokenHash: hashResetToken(token),
            passwordResetExpires: { $gt: new Date() },
        });
        if (!user) {
            return res.status(400).json({ message: 'This reset link is invalid or has expired.' });
        }
        await SiteUserModel.updateOne({ _id: user._id }, {
            $set: {
                passwordHash: await hashSitePassword(password),
                passwordChangedAt: new Date(),
            },
            $unset: { passwordResetTokenHash: 1, passwordResetExpires: 1 },
        });
        await magicLinkService.invalidateAllForUser(String(user._id), 'password-reset');
        res.json({ message: 'Your password has been updated. You can sign in now.' });
    }
    catch (err) {
        next(err);
    }
});
router.get('/site-user/me', requireAuth, async (req, res, next) => {
    try {
        if (req.user?.role !== 'site_user') {
            return res.status(403).json({ message: 'Not a site user' });
        }
        const user = await SiteUserModel.findById(req.user.userId);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        res.json({
            ...publicSiteUser(user),
            favorites: user.favorites || [],
            search_history: user.searchHistory || [],
            created_at: user.createdAt,
        });
    }
    catch (err) {
        next(err);
    }
});
router.patch('/site-user/me', requireAuth, async (req, res, next) => {
    try {
        if (req.user?.role !== 'site_user') {
            return res.status(403).json({ message: 'Not a site user' });
        }
        const { name, email, phone, contactPreference, password } = req.body;
        const updates = {};
        if (name !== undefined)
            updates['name'] = name;
        if (email !== undefined)
            updates['email'] = email.toLowerCase();
        if (phone !== undefined) {
            // Item 29: a phone step may complete the account, never blank it out.
            if (typeof phone !== 'string' || !phone.trim()) {
                return res.status(400).json({ message: 'A valid phone number is required' });
            }
            updates['phone'] = phone.trim();
        }
        if (contactPreference !== undefined) {
            if (contactPreference !== 'call' && contactPreference !== 'text') {
                return res.status(400).json({ message: 'contactPreference must be call or text' });
            }
            updates['contactPreference'] = contactPreference;
        }
        let passwordChanged = false;
        if (password) {
            const salt = crypto.randomBytes(16).toString('hex');
            const derived = (await scryptAsync(password, salt, 64));
            updates['passwordHash'] = `${salt}:${derived.toString('hex')}`;
            updates['passwordChangedAt'] = new Date();
            passwordChanged = true;
        }
        const user = await SiteUserModel.findByIdAndUpdate(req.user.userId, passwordChanged
            ? {
                $set: updates,
                $unset: { passwordResetTokenHash: 1, passwordResetExpires: 1 },
            }
            : { $set: updates }, { new: true });
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        if (passwordChanged) {
            await magicLinkService.invalidateAllForUser(String(req.user.userId), 'password-change');
        }
        res.json(publicSiteUser(user));
    }
    catch (err) {
        next(err);
    }
});
router.delete('/site-user/me', requireAuth, async (req, res, next) => {
    try {
        if (req.user?.role !== 'site_user') {
            return res.status(403).json({ message: 'Not a site user' });
        }
        await SiteUserModel.deleteOne({ _id: req.user.userId });
        res.json({ result: true });
    }
    catch (err) {
        next(err);
    }
});
// Site Mongo dual-write removed — saved searches are Repliers-native only
// (frontend APISaveSearch → /searches). Keep 410 so stale clients fail loudly.
const siteSavedSearchGone = (_req, res) => {
    res.status(410).json({
        message: 'Site saved-search store removed. Use Repliers /searches via APISaveSearch.',
    });
};
router.get('/site-saved-searches', requireAuth, siteSavedSearchGone);
router.post('/site-saved-searches', requireAuth, siteSavedSearchGone);
router.patch('/site-saved-searches/:id', requireAuth, siteSavedSearchGone);
router.delete('/site-saved-searches/:id', requireAuth, siteSavedSearchGone);
router.get('/site-favorites', requireAuth, async (req, res, next) => {
    try {
        if (req.user?.role !== 'site_user') {
            return res.status(403).json({ message: 'Not a site user' });
        }
        const user = await SiteUserModel.findById(req.user.userId);
        res.json({ favorites: user?.favorites || [] });
    }
    catch (err) {
        next(err);
    }
});
router.post('/site-favorites', requireAuth, async (req, res, next) => {
    try {
        if (req.user?.role !== 'site_user') {
            return res.status(403).json({ message: 'Not a site user' });
        }
        // Item 29: saved favorites require a complete account (phone on file),
        // checked on the server so it cannot be skipped client-side.
        const account = await SiteUserModel.findById(req.user.userId).select('phone').lean();
        if (!account?.phone) {
            return res.status(403).json({ message: 'A phone number is required to save favorites', code: 'PHONE_REQUIRED' });
        }
        const { mlsNumber, address, price, boardId } = req.body;
        if (!mlsNumber) {
            return res.status(400).json({ message: 'mlsNumber is required' });
        }
        const user = await SiteUserModel.findById(req.user.userId);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        const favorites = [...(user.favorites || [])];
        if (favorites.some((f) => f['mlsNumber'] === mlsNumber)) {
            return res.json({ favorites });
        }
        // Mirror to Repliers so the listing appears in the Repliers favorites list
        // and participates in notification matching.
        let repliersId;
        if (user.repliersClientId) {
            try {
                await favoritesService.add({
                    clientId: user.repliersClientId,
                    mlsNumber,
                    boardId,
                });
                // Fetch back to get the favoriteId Repliers assigned.
                const rplFavs = await favoritesService.get(user.repliersClientId);
                const match = rplFavs.favorites.find((f) => f['mlsNumber'] === mlsNumber);
                repliersId = match?.favoriteId;
            }
            catch (rplErr) {
                logger.error({ err: rplErr, data: { mlsNumber, userId: String(user._id) } }, '[auth.site-favorites] Repliers favorites mirror failed; local record saved');
            }
        }
        favorites.push({
            mlsNumber,
            address,
            price,
            boardId,
            savedAt: new Date().toISOString(),
            ...(repliersId !== undefined ? { repliersId } : {}),
        });
        user.favorites = favorites;
        await user.save();
        // SureSend saved_property: every heart/star on the site funnels through
        // this route, so one server-side event covers all of them (ad-blocker
        // proof). Only fires on a genuine add — the dedupe branch above returns
        // early for repeat saves.
        void trackLeadActivitySafe(buildFavoriteActivity({
            email: user.email,
            mlsNumber,
            address,
            price,
        }));
        // Zillow-parity: a favorite after ≥14 quiet days tags "Reengaged Buyer".
        void (async () => {
            await evaluateFavoriteRules({
                userId: String(user._id),
                email: user.email,
                mlsNumber,
                previousActivityAt: user.lastActivityAt ?? null,
            });
            await touchSiteUserActivity(String(user._id));
        })().catch((err) => logger.error({ err, data: { mlsNumber } }, '[auth.site-favorites] favorite rules failed'));
        res.json({ favorites });
    }
    catch (err) {
        next(err);
    }
});
router.delete('/site-favorites/:mlsNumber', requireAuth, async (req, res, next) => {
    try {
        if (req.user?.role !== 'site_user') {
            return res.status(403).json({ message: 'Not a site user' });
        }
        const user = await SiteUserModel.findById(req.user.userId);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        const allFavorites = (user.favorites || []);
        const target = allFavorites.find((f) => f['mlsNumber'] === req.params.mlsNumber);
        // Mirror deletion to Repliers if we stored a favoriteId.
        if (target && user.repliersClientId) {
            const repliersId = target['repliersId'];
            if (repliersId) {
                try {
                    await favoritesService.delete(user.repliersClientId, repliersId);
                }
                catch (rplErr) {
                    logger.error({ err: rplErr, data: { repliersId, mlsNumber: req.params.mlsNumber } }, '[auth.site-favorites] Repliers favorites delete failed; removing local record anyway');
                }
            }
        }
        const favorites = allFavorites.filter((f) => f['mlsNumber'] !== req.params.mlsNumber);
        user.favorites = favorites;
        await user.save();
        res.json({ favorites });
    }
    catch (err) {
        next(err);
    }
});
router.post('/site-search-history', requireAuth, async (req, res, next) => {
    try {
        if (req.user?.role !== 'site_user') {
            return res.status(403).json({ message: 'Not a site user' });
        }
        const { filters, label } = req.body;
        if (!filters) {
            return res.status(400).json({ message: 'Filters are required' });
        }
        const user = await SiteUserModel.findById(req.user.userId);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        const history = [
            ...(user.searchHistory || []),
        ];
        const timestamp = new Date().toISOString();
        const mlsNumber = typeof filters['mlsNumber'] === 'string' ? filters['mlsNumber'] : null;
        const isPropertyView = filters['type'] === 'property_view' && Boolean(mlsNumber);
        // Property views: keep one entry per MLS (most recent first).
        if (isPropertyView && mlsNumber) {
            const next = history.filter((entry) => {
                const f = (entry['filters'] || {});
                return !(f['type'] === 'property_view' && f['mlsNumber'] === mlsNumber);
            });
            next.unshift({
                filters: { mlsNumber, type: 'property_view' },
                label,
                timestamp,
            });
            if (next.length > 50)
                next.length = 50;
            user.searchHistory = next;
            await user.save();
            const zip = typeof filters['zip'] === 'string' && filters['zip'].trim()
                ? filters['zip'].trim()
                : undefined;
            const forRent = filters['forRent'] === true;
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
                    forRent,
                });
                await evaluateViewRules({
                    userId: String(user._id),
                    email: user.email,
                    mlsNumber,
                    ...(zip ? { zip } : {}),
                    forRent,
                    ...(label ? { label } : {}),
                    previousActivityAt: user.lastActivityAt ?? null,
                });
                await touchSiteUserActivity(String(user._id));
            })().catch((err) => logger.error({ err, data: { mlsNumber } }, '[auth.site-search-history] view pipeline failed'));
            return res.json({ search_history: next });
        }
        history.unshift({ filters, label, timestamp });
        if (history.length > 50)
            history.length = 50;
        user.searchHistory = history;
        await user.save();
        res.json({ search_history: history });
    }
    catch (err) {
        next(err);
    }
});
router.get('/site-search-history', requireAuth, async (req, res, next) => {
    try {
        if (req.user?.role !== 'site_user') {
            return res.status(403).json({ message: 'Not a site user' });
        }
        const user = await SiteUserModel.findById(req.user.userId);
        res.json({ search_history: user?.searchHistory || [] });
    }
    catch (err) {
        next(err);
    }
});
router.post('/admin-login', loginRateLimit, async (req, res, next) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }
        const user = await AdminUserModel.findOne({ email: email.toLowerCase() });
        if (!user) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }
        const parts = user.passwordHash.split(':');
        const salt = parts[0];
        const storedHash = parts[1];
        const derived = (await scryptAsync(password, salt, 64));
        if (derived.toString('hex') !== storedHash) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }
        const org = await OrganizationModel.findOne({ slug: 'default' });
        const orgId = org?.id || org?._id;
        const token = jwt.sign({
            email: user.email,
            sub: user.id,
            role: UserRole.Admin,
            orgId,
        }, jwtKeys.private, {
            algorithm: 'RS256',
            expiresIn: '7d',
            issuer: process.env['JWT_ISSUER'] || 'http://repliers-proxy',
            jwtid: crypto.randomUUID(),
        });
        res.json({
            token,
            profile: {
                id: user.id,
                email: user.email,
                fname: user.firstName,
                lname: user.lastName,
                role: user.role,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
router.post('/magic-link/redeem', magicLinkRateLimit, async (req, res, next) => {
    try {
        const { token } = req.body;
        if (!token) {
            return res.status(400).json({ message: 'token is required' });
        }
        const result = await magicLinkService.redeem(token);
        if (!result) {
            return res.status(410).json({ error: 'invalid-or-expired-token' });
        }
        const user = await SiteUserModel.findById(result.userId);
        if (!user) {
            return res.status(404).json({ error: 'user-not-found' });
        }
        // SureSend return visit — every redeemed magic link is an existing
        // account holder returning (24h dedupe applies).
        void recordReturnVisit(user.id, 'magic-link');
        void touchSiteUserActivity(user.id);
        res.json({
            token: signSiteUserToken(user),
            user: {
                id: user.id,
                email: user.email,
                name: user.name,
                phone: user.phone,
            },
            destinationPath: result.destinationPath,
            purpose: result.purpose,
        });
    }
    catch (err) {
        next(err);
    }
});
router.post('/admin/repliers-backfill', requireAdminApi, async (req, res, next) => {
    try {
        const limit = Math.min(Number(req.query['limit']) || 50, 500);
        const result = await repliersClientsService.backfillMissing(limit);
        res.json(result);
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=auth.js.map