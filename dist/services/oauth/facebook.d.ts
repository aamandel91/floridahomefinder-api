import OAuthBaseAdapter, { OAuthAdapterExtractedUser } from './base.js';
import type { AppConfig } from '../../config.js';
import { JwtPayload } from 'jsonwebtoken';
export default class OAuthFacebookAdapter implements OAuthBaseAdapter {
    private config;
    constructor(config: AppConfig);
    extractUserInfo(payload: JwtPayload): Promise<OAuthAdapterExtractedUser>;
}
//# sourceMappingURL=facebook.d.ts.map