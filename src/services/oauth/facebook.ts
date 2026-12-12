import OAuthBaseAdapter, { OAuthAdapterExtractedUser } from './base.js'
import type { AppConfig } from '../../config.js'
import { JwtPayload } from 'jsonwebtoken'
export default class OAuthFacebookAdapter implements OAuthBaseAdapter {
  constructor(
    private config: AppConfig
  ) {}
  async extractUserInfo(
    payload: JwtPayload
  ): Promise<OAuthAdapterExtractedUser> {
    return {
      agentId: this.config.repliers.clients.defaultAgentId,
      email: payload['email'],
      fname: payload['given_name'],
      lname: payload['family_name'],
      status: true
    }
  }
}
