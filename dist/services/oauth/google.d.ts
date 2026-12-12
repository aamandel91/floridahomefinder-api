import OAuthBaseAdapter, { OAuthAdapterExtractedUser } from './base.js';
import type { AppConfig } from '../../config.js';
import { JwtPayload } from 'jsonwebtoken';
export default class OAuthGoogleAdapter implements OAuthBaseAdapter {
    private config;
    constructor(config: AppConfig);
    extractUserInfo(payload: JwtPayload, _access_token: string): Promise<OAuthAdapterExtractedUser>;
}
//# sourceMappingURL=google.d.ts.map