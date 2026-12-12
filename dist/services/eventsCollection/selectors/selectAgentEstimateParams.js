import _debug from 'debug';
import BaseEventCollectionSelector from './baseEventCollectionSelector.js';
import { agentsCreateEstimateSchema } from '../../../validate/agent.js';
const debug = _debug('repliers:services:SelectAgentEstimateParams');
export default class SelectAgentEstimateParams extends BaseEventCollectionSelector {
    usersService;
    repliers;
    agentsService;
    bossService;
    config;
    constructor(usersService, repliers, agentsService, bossService, config) {
        super(repliers, agentsService, bossService, config);
        this.usersService = usersService;
        this.repliers = repliers;
        this.agentsService = agentsService;
        this.bossService = bossService;
        this.config = config;
    }
    select = async (ctx) => {
        try {
            const { error, value } = agentsCreateEstimateSchema.validate({
                ...ctx.request.body,
                clientId: ctx['params'].clientId,
                agentId: ctx.state['user'].sub
            });
            if (error) {
                throw error; // goto is fine here
            }
            const defaults = await this.getDefaults(ctx);
            const { address, details } = value;
            const price = this.isEstimateModel(ctx.response.body)
                ? ctx.response.body.estimate
                : undefined;
            const agentProps = await this.getAgent(value.agentId);
            return {
                ...defaults,
                person: {
                    ...defaults.person,
                    ...(await this.getOwner(value)),
                    tags: [
                        ...this.getSellIntentionTag(value),
                        ...(defaults.person.tags || [])
                    ],
                    ...agentProps
                },
                property: {
                    street: `${address?.streetNumber} ${address?.streetName} ${address?.streetSuffix}`,
                    city: address?.city,
                    code: address?.zip,
                    price,
                    type: details?.style,
                    bedrooms: this.stringifyIfSet(details?.numBedrooms),
                    bathrooms: this.stringifyIfSet(details?.numBathrooms),
                    area: this.stringifyIfSet(details?.sqft)
                },
                type: 'Seller Inquiry'
            };
        }
        catch (error) {
            debug('Fail to generate FUB params due to error %O', error);
            return null;
        }
    };
    async getOwner(estimate) {
        if (estimate.clientId) {
            const client = await this.usersService.info(estimate.clientId);
            return client
                ? {
                    emails: [
                        {
                            value: client.email,
                            type: 'main'
                        }
                    ],
                    phones: [
                        {
                            value: client.phone,
                            type: 'main'
                        }
                    ]
                }
                : {};
        }
        return {};
    }
}
//# sourceMappingURL=selectAgentEstimateParams.js.map