import { OAuthProviders, UserRole } from '../constants.js'
import type { AppConfig } from '../config.js'
import { ApiError } from '../lib/errors.js'
import jwt, { JwtPayload } from 'jsonwebtoken'
import AuthService, {
  agentProfilKeys,
  AuthResponseDto,
  userProfilKeys,
} from './auth.js'
import { IncomingMessage } from 'http'
import RepliersClients, { RplClientsClient } from './repliers/clients.js'
import RepliersAgents, { RplAgentsAgent } from './repliers/agents.js'
import OAuthBaseAdapter from './oauth/base.js'
import _ from 'lodash'
import _debug from 'debug'
import EventsCollectionService from './eventsCollection/eventsCollection.js'
import BossService from './boss.js'
import SelectClientRegistrationParams from './eventsCollection/selectors/selectClientRegistrationParams.js'
import TrafficSourceService from './trafficSource.js'
import type { Logger } from 'pino'
import { getOAuthClient } from './oauthClients.js'

const debug = _debug('repliers:services:oauth')

export default class OAuthService {
  private adapters: Record<OAuthProviders, OAuthBaseAdapter>

  constructor(
    private logger: Logger,
    private config: AppConfig,
    private repliersClients: RepliersClients,
    private repliersAgents: RepliersAgents,
    private authService: AuthService,
    private eventsCollection: EventsCollectionService,
    private boss: BossService,
    private registerClientSelector: SelectClientRegistrationParams,
    private trafficSourceService: TrafficSourceService,
    oauthGoogleAdapter: OAuthBaseAdapter,
    oauthFacebookAdapter: OAuthBaseAdapter,
  ) {
    this.adapters = {
      google: oauthGoogleAdapter,
      facebook: oauthFacebookAdapter,
    }
  }

  public async url(provider: OAuthProviders) {
    const client = await getOAuthClient(provider)
    const scopes = this.config.auth.oauth[provider].scopes
    return client.authorizationUrl({
      scope: scopes,
    })
  }

  public async callback(
    provider: OAuthProviders,
    req: IncomingMessage,
  ): Promise<AuthResponseDto> {
    debug('callback for %s', provider)
    const client = await getOAuthClient(provider)
    const params = client.callbackParams(req)
    const redirectUri = this.config.auth.oauth[provider].redirect_uri
    const tokens = await client.callback(redirectUri, params)
    if (!tokens.id_token) {
      this.logger.error(
        { data: { req } },
        `400 - [OAuthService: callback]: No id_token received from ${provider}`,
      )
      throw new ApiError(
        `No id_token recieved from ${provider}, probably insufficient scopes configured for app`,
        400,
      )
    }
    const userInfo = jwt.decode(tokens.id_token, { json: true })
    if (!userInfo) {
      throw new ApiError(`Cant decode id_token from ${provider}`, 400)
    }
    debug('userInfo: %O', userInfo)
    const maybeClients = await this.repliersClients.filter({
      email: userInfo['email'],
    })
    let user: RplClientsClient
    const payload: JwtPayload = {}

    if (maybeClients.clients[0] === undefined) {
      const maybeAgents = await this.repliersAgents.filter({
        email: userInfo['email'],
        status: true,
      })
      const maybeAgent = this.getAgentWithEmail(
        userInfo['email'],
        maybeAgents.agents,
      )
      if (maybeAgent) {
        debug('Agent logging in: %O', maybeAgent)
        return this.agentLogin(maybeAgent)
      }
      const userProfile = await this.adapters[provider].extractUserInfo(
        userInfo,
        tokens.access_token,
      )
      user = await this.repliersClients.create({ ...userProfile })
      this.reportClientRegistration(user, provider)
    } else {
      user = maybeClients.clients[0]
    }
    payload['email'] = userInfo['email']
    payload['sub'] = user.clientId.toString()
    const token = await this.authService.generateToken(payload)
    const profile = _.pick(user, userProfilKeys)
    return { token, profile }
  }

  private getAgentWithEmail(email: string, agents: RplAgentsAgent[]) {
    return agents.find(
      (agent) => agent.email.toLowerCase() === email.toLowerCase(),
    )
  }

  private async agentLogin(agent: RplAgentsAgent) {
    const fubUser = await this.boss.getUsers({ email: agent.email })
    const payload: JwtPayload = {
      email: agent.email,
      sub: agent.agentId.toString(),
      role: UserRole.Agent,
      external: {
        fub_id: fubUser?.users?.[0]?.id,
      },
    }
    const token = await this.authService.generateToken(payload)
    const profile = _.pick(agent, agentProfilKeys)
    return { token, profile }
  }

  private async reportClientRegistration(
    user: RplClientsClient,
    provider: string,
  ) {
    const trafficSource = await this.trafficSourceService.getTrafficSource(
      user.clientId,
    )

    let trafficSourceForReport:
      | {
          utmSource?: string
          utmMedium?: string
          utmCampaign?: string
          trafficType?: string
          landingPage?: string
        }
      | undefined
    if (trafficSource) {
      trafficSourceForReport = {}
      if (trafficSource.utmSource !== undefined)
        trafficSourceForReport.utmSource = trafficSource.utmSource
      if (trafficSource.utmMedium !== undefined)
        trafficSourceForReport.utmMedium = trafficSource.utmMedium
      if (trafficSource.utmCampaign !== undefined)
        trafficSourceForReport.utmCampaign = trafficSource.utmCampaign
      if (trafficSource.trafficType !== undefined)
        trafficSourceForReport.trafficType = trafficSource.trafficType
      if (trafficSource.landingPage !== undefined)
        trafficSourceForReport.landingPage = trafficSource.landingPage
    }
    const selectInput: Record<string, unknown> = { user, provider }
    if (trafficSourceForReport !== undefined)
      selectInput['trafficSource'] = trafficSourceForReport
    const params = await this.registerClientSelector.select(selectInput as any)
    if (!params) {
      debug('reportClientRegistration: params is null')
      return
    }
    this.eventsCollection.eventsCreate(params)
  }
}
