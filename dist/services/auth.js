import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import _debug from 'debug';
import _ from 'lodash';
import ms from 'ms';
import { ApiError } from '../lib/errors.js';
import { UserRole } from '../constants.js';
import { isFromFollowUpBoss } from '../lib/boss/auth.js';
import { calcSignature } from '../lib/utils.js';
const debug = _debug('repliers:services:auth');
export const userProfilKeys = [
    'fname',
    'lname',
    'phone',
    'email',
    'status',
    'preferences',
    'tags'
];
export const agentProfilKeys = [
    'fname',
    'lname',
    'phone',
    'email',
    'status'
];
export default class AuthService {
    logger;
    config;
    keys;
    db;
    clients;
    messages;
    blocklistRepository;
    codegen;
    eventsCollection;
    aclRepo;
    registerClientSelector;
    trafficSourceService;
    constructor(logger, 
    // used normally for each request
    config, keys, db, clients, messages, blocklistRepository, codegen, eventsCollection, aclRepo, registerClientSelector, trafficSourceService) {
        this.logger = logger;
        this.config = config;
        this.keys = keys;
        this.db = db;
        this.clients = clients;
        this.messages = messages;
        this.blocklistRepository = blocklistRepository;
        this.codegen = codegen;
        this.eventsCollection = eventsCollection;
        this.aclRepo = aclRepo;
        this.registerClientSelector = registerClientSelector;
        this.trafficSourceService = trafficSourceService;
    }
    async generateToken(payload, expiresIn) {
        let defaultExpire = this.config.auth.jwt.expire;
        if (!this.config.app.disable_persistence) {
            const acl = await this.aclRepo.getUserAcl(payload['email']);
            const role = acl?.role || payload['role'] || UserRole.User;
            payload['role'] = role;
            const roleOverride = this.getRoleOverride(role);
            defaultExpire = (roleOverride && roleOverride.expire) || defaultExpire;
            debug(`[generateToken]: email: ${payload['email']}, acl.role: ${acl?.role}, inferred role: ${role}, expire: ${defaultExpire}`);
        }
        const signInOptions = {
            // RS256 uses a public/private key pair. The API provides the private key
            // to generate the JWT. The client gets a public key to validate the
            // signature
            algorithm: 'RS256',
            expiresIn: (expiresIn || defaultExpire),
            issuer: this.config.auth.jwt.issuer,
            jwtid: crypto.randomUUID()
        };
        return jwt.sign(payload, this.keys.private, signInOptions);
    }
    getRoleOverride(role) {
        if (this.config.auth.roleOverrides &&
            role in this.config.auth.roleOverrides) {
            return this.config.auth.roleOverrides[role]?.jwt;
        }
        return undefined;
    }
    async useOtp(params) {
        const code = await this.db.get(params.code);
        if (!code) {
            throw new ApiError('The OTP link you follow has already been used or expired. Go to Sign in to request a new link.', 403);
        }
        const user = await this.clients.get(code.clientId);
        const payload = {
            email: user.email,
            sub: user.clientId.toString()
        };
        const token = await this.generateToken(payload);
        const profile = _.pick(user, userProfilKeys);
        await this.db.delete(params.code);
        return {
            token,
            profile
        };
    }
    async login(params, hasUser) {
        let user;
        if (!hasUser) {
            const result = await this.clients.filter({
                email: params.email,
                phone: params.phone,
                operator: 'OR'
            });
            user = result.clients.at(0);
            if (!user) {
                this.logger.error({
                    data: {
                        params
                    }
                }, '404 - [AuthService: login]:  User Not Found');
                throw new ApiError('User not found', 404);
            }
        }
        else {
            user = hasUser;
        }
        if (!user.preferences?.email || user.preferences.unsubscribe) {
            try {
                await this.ensureMailingAllowed(user);
            }
            catch (err) {
                debug('Error ensuring user can receive email: %O', err);
                this.logger.error({
                    data: {
                        user
                    }
                }, '500 - [AuthService: login]: Error ensuring user can receive email');
                throw new ApiError('Error ensuring user can receive email', 500);
            }
        }
        const code = await this.sendOtp(user.clientId, user.agentId);
        return this.config.auth.otp.debug_expose_code
            ? {
                code
            }
            : undefined;
    }
    async sendOtp(clientId, agentId = this.config.repliers.clients.defaultAgentId) {
        await this.otpSendRateOpened(clientId);
        const code = this.codegen.generate();
        await this.db.set(code, {
            clientId
        }, this.config.auth.otp.ttl_ms);
        await this.db.set(this.otpSentKey(clientId), Date.now(), this.config.auth.otp.resend_ttl_ms);
        debug('OTP Code: %s', code);
        const content = this.formatOtpMessageContent(code);
        const message = await this.messages.send({
            agentId,
            clientId,
            sender: 'agent',
            content
        });
        debug('message delivery result: %O', message);
        return code;
    }
    async otpSendRateOpened(clientId) {
        const lastSent = await this.db.get(this.otpSentKey(clientId));
        if (lastSent) {
            this.logger.error({
                data: {
                    clientId
                }
            }, '403 - [AuthService: otpSendRateOpened]: You have already requested a new OTP. Please wait before requesting another one.');
            throw new ApiError('You have already requested a new OTP. Please wait before requesting another one.', 403);
        }
    }
    otpSentKey(clientId) {
        return `otp_sent_${clientId}`;
    }
    formatOtpMessageContent(code) {
        const linkTypeContent = {
            message: this.config.auth.otp.message,
            links: [`${this.config.auth.otp.uri}?code=${code}`]
        };
        const codeTypeMessage = `${this.config.auth.otp.message} ${code}`;
        switch (this.config.auth.otp.message_type) {
            case 'link':
                return linkTypeContent;
            case 'code':
                return {
                    message: codeTypeMessage
                };
            case 'link_and_code':
                return {
                    message: codeTypeMessage,
                    links: [`${this.config.auth.otp.uri}?code=${code}`]
                };
            default:
                return linkTypeContent;
        }
    }
    async ensureMailingAllowed(client) {
        await this.clients.update({
            clientId: client.clientId,
            agentId: client.agentId,
            preferences: {
                email: true,
                unsubscribe: false
            }
        });
    }
    async refresh(payload) {
        if (!payload.iat || !payload.exp) {
            this.logger.error({
                data: {
                    payload
                }
            }, "500 - [AuthService: refresh]: Token doesn't include expiration info, cant refresh token");
            throw new ApiError("Token doesn't include expiration info, cant refresh token");
        }
        // we don't need iss and jti in payload for new token
        const { iat, exp, iss: _iss, jti: jti, ...newPayload } = payload;
        const diff = exp - iat;
        const expiresIn = `${diff}s`;
        const token = await this.generateToken(newPayload, expiresIn);
        if (jti) {
            // always true
            // Revoking previous token on refresh
            await this.blocklistRepository.create(jti, exp);
        }
        return {
            token
        };
    }
    async logout(jti, exp) {
        return this.blocklistRepository.create(jti, exp);
    }
    async isRevoked(jti) {
        const revoke = await this.blocklistRepository.isRevoked(jti);
        return !!revoke;
    }
    async cleanupExpired() {
        return this.blocklistRepository.cleanupExpired();
    }
    async signup(params) {
        // create user
        const userInfo = await this.clients.create({
            agentId: this.config.repliers.clients.defaultAgentId,
            fname: params.fname,
            lname: params.lname,
            email: params.email,
            phone: params.phone, // Now required
            preferences: {
                email: true,
                sms: true,
                unsubscribe: false
            },
            status: true
        });
        // Store traffic source information
        const trafficSourceInput = { clientId: userInfo.clientId };
        if (params.utmSource !== undefined)
            trafficSourceInput.utmSource = params.utmSource;
        if (params.utmMedium !== undefined)
            trafficSourceInput.utmMedium = params.utmMedium;
        if (params.utmCampaign !== undefined)
            trafficSourceInput.utmCampaign = params.utmCampaign;
        if (params.utmTerm !== undefined)
            trafficSourceInput.utmTerm = params.utmTerm;
        if (params.utmContent !== undefined)
            trafficSourceInput.utmContent = params.utmContent;
        if (params.referer !== undefined)
            trafficSourceInput.referer = params.referer;
        if (params.landingPage !== undefined)
            trafficSourceInput.landingPage = params.landingPage;
        const trafficSourceData = await this.trafficSourceService.storeTrafficSource(trafficSourceInput);
        // Report registration with traffic source information
        const trafficSourceForReport = {};
        if (trafficSourceData) {
            if (trafficSourceData.utmSource !== undefined)
                trafficSourceForReport.utmSource = trafficSourceData.utmSource;
            if (trafficSourceData.utmMedium !== undefined)
                trafficSourceForReport.utmMedium = trafficSourceData.utmMedium;
            if (trafficSourceData.utmCampaign !== undefined)
                trafficSourceForReport.utmCampaign = trafficSourceData.utmCampaign;
            if (trafficSourceData.trafficType !== undefined)
                trafficSourceForReport.trafficType = trafficSourceData.trafficType;
            if (trafficSourceData.landingPage !== undefined)
                trafficSourceForReport.landingPage = trafficSourceData.landingPage;
        }
        this.reportClientRegistration(userInfo, params.referer || '', trafficSourceData ? trafficSourceForReport : undefined);
        // and follow otp login flow
        return this.login({
            email: userInfo.email,
            phone: userInfo.phone
        }, userInfo);
    }
    async useRepliersToken(params) {
        if (!this.config.auth.emailtoken.enabled) {
            this.logger.error({
                data: {
                    params
                }
            }, '400 - [AuthService: useRepliersToken]: Endpoint is not activated');
            throw new ApiError('Endpoint is not activated', 400);
        }
        const repliersToken = params.token;
        const messageRes = await this.messages.get({
            token: repliersToken
        });
        if (messageRes.messages.length === 0 ||
            messageRes.messages[0] === undefined) {
            this.logger.error({
                data: {
                    params
                }
            }, '404 - [AuthService: useRepliersToken]: Email token is invalid');
            throw new ApiError('Email token is invalid', 403);
        }
        const message = messageRes.messages[0];
        if (new Date().getTime() - new Date(message.delivery.sentDateTime).getTime() >
            ms(this.config.auth.emailtoken.expire)) {
            let statusCode = 403;
            let msg = 'Email token has expired';
            if (this.config.auth.emailtoken.auto_otp) {
                await this.sendOtp(message.clientId, message.agentId);
                statusCode = 412;
                msg =
                    'Email token has expired. Please check your email/text for a new authentication link';
            }
            this.logger.error({
                data: {
                    params
                }
            }, `${statusCode} - [AuthService: useRepliersToken]: ${msg}`);
            throw new ApiError(msg, statusCode);
        }
        const clientId = messageRes.messages[0].clientId;
        const userInfo = await this.clients.get(clientId);
        const payload = {
            email: userInfo.email,
            sub: userInfo.clientId.toString()
        };
        const token = await this.generateToken(payload);
        const profile = _.pick(userInfo, userProfilKeys);
        return {
            token: token,
            profile
        };
    }
    async reportClientRegistration(user, referer, trafficSource) {
        try {
            const selectInput = {
                user,
                provider: 'otp',
                referer
            };
            if (trafficSource !== undefined)
                selectInput.trafficSource = trafficSource;
            const params = await this.registerClientSelector.select(selectInput);
            if (!params) {
                debug('reportClientRegistration: params is null');
                return;
            }
            this.eventsCollection.eventsCreate(params);
        }
        catch (err) {
            debug('reportClientRegistration: error %O', err);
        }
    }
    async embedLogin(params) {
        const { context, signature } = params;
        const isValid = isFromFollowUpBoss(context, signature, this.config.boss.system_key);
        if (!isValid) {
            throw new ApiError('Invalid signature', 401);
        }
        const decodedContext = JSON.parse(Buffer.from(context, 'base64').toString('utf8'));
        const jwt = await this.generateToken({
            email: decodedContext.user.email,
            role: UserRole.Agent
        });
        const clientSignature = calcSignature(decodedContext.person.id.toString(), this.config.auth.agents_signature_salt);
        return {
            jwt,
            clientSignature
        };
    }
}
//# sourceMappingURL=auth.js.map