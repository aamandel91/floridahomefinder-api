import { JwtPayload } from 'jsonwebtoken';
import Keyv from 'keyv';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import { BlocklistRepository } from '../repository/blocklist.js';
import { AuthEmbedDto, AuthRepliersTokenDto, UserLoginDto, UserOtpDto, UserSignupDto } from '../validate/auth.js';
import RepliersClients, { RplClientsClient, RplClientsGetResponse } from './repliers/clients.js';
import RepliersMessages from './repliers/messages.js';
import Codegen from './auth/codegen.js';
import EventsCollectionService from './eventsCollection/eventsCollection.js';
import { AclRepository } from '../repository/acl.js';
import { RplAgentsAgent } from './repliers/agents.js';
import SelectClientRegistrationParams from './eventsCollection/selectors/selectClientRegistrationParams.js';
import TrafficSourceService from './trafficSource.js';
export type AgentProfile = Pick<RplAgentsAgent, 'email' | 'fname' | 'lname' | 'phone' | 'status'>;
export type UserProfile = Pick<RplClientsClient, 'email' | 'fname' | 'lname' | 'phone' | 'status' | 'preferences' | 'tags'>;
export declare const userProfilKeys: Array<keyof UserProfile>;
export declare const agentProfilKeys: Array<keyof AgentProfile>;
export interface AuthResponseDto {
    profile: UserProfile | AgentProfile;
    token: string | undefined;
}
export type AuthLoginResponseDto = {
    code: string;
} | undefined;
export interface KeyvClientOtpItem {
    clientId: number;
}
export default class AuthService {
    private logger;
    private config;
    private keys;
    private db;
    private clients;
    private messages;
    private blocklistRepository;
    private codegen;
    private eventsCollection;
    private aclRepo;
    private registerClientSelector;
    private trafficSourceService;
    constructor(logger: Logger, config: AppConfig, keys: {
        private: Buffer;
        public: Buffer;
    }, db: Keyv, clients: RepliersClients, messages: RepliersMessages, blocklistRepository: BlocklistRepository, codegen: Codegen, eventsCollection: EventsCollectionService, aclRepo: AclRepository, registerClientSelector: SelectClientRegistrationParams, trafficSourceService: TrafficSourceService);
    generateToken(payload: JwtPayload, expiresIn?: string): Promise<string>;
    private getRoleOverride;
    useOtp(params: UserOtpDto): Promise<AuthResponseDto>;
    login(params: UserLoginDto, hasUser?: RplClientsGetResponse): Promise<AuthLoginResponseDto>;
    sendOtp(clientId: number, agentId?: number): Promise<string>;
    private otpSendRateOpened;
    private otpSentKey;
    private formatOtpMessageContent;
    private ensureMailingAllowed;
    refresh(payload: JwtPayload): Promise<{
        token: string;
    }>;
    logout(jti: string, exp: number): Promise<boolean>;
    isRevoked(jti: string): Promise<boolean>;
    cleanupExpired(): Promise<boolean>;
    signup(params: UserSignupDto): Promise<AuthLoginResponseDto>;
    useRepliersToken(params: AuthRepliersTokenDto): Promise<{
        token: string;
        profile: Pick<RplClientsGetResponse, "status" | "email" | "phone" | "fname" | "lname" | "tags" | "preferences">;
    }>;
    private reportClientRegistration;
    embedLogin(params: AuthEmbedDto): Promise<{
        jwt: string;
        clientSignature: string;
    }>;
}
//# sourceMappingURL=auth.d.ts.map