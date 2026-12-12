import { listingsSingleSchema } from '../../../validate/listings.js';
import _debug from 'debug';
import { RplType } from '../../../types/repliers.js';
const debug = _debug('repliers:services:BaseEventCollectionSelector');
export default class BaseEventCollectionSelector {
    repliers;
    agentsService;
    bossService;
    config;
    constructor(repliers, agentsService, bossService, config) {
        this.repliers = repliers;
        this.agentsService = agentsService;
        this.bossService = bossService;
        this.config = config;
    }
    async getPerson(email, defaults = {}) {
        // todo: fetch person info if needed
        return {
            ...defaults,
            emails: [
                {
                    value: email,
                    type: 'main'
                }
            ]
        };
    }
    async getDefaults(ctx) {
        return {
            pageReferrer: ctx.request.headers.referer,
            occurredAt: new Date().toISOString(),
            person: await this.getPerson(ctx.state['user']?.email)
        };
    }
    buildPropertyUrl(mlsNumber, boardId) {
        if (boardId) {
            return this.config.eventsCollection.propertyUrl
                .replace('[MLS_NUMBER]', mlsNumber.toString())
                .replace('[BOARD_ID]', boardId.toString());
        }
        return this.config.eventsCollection.propertyUrl
            .replace('[MLS_NUMBER]', mlsNumber.toString())
            .replace('boardId=[BOARD_ID]', '');
    }
    mapRplPropertyToBoss(property) {
        return {
            street: this.addressShort(property.address),
            city: property.address?.['city'],
            state: property.address?.['state'],
            code: property.address?.['zip'],
            mlsNumber: property?.['mlsNumber'],
            price: Number(property?.['listPrice']),
            forRent: property?.['type']?.toLowerCase() === RplType.Lease,
            type: property?.['type'],
            bedrooms: property?.['details']?.['numBedrooms'],
            bathrooms: property?.['details']?.['numBathrooms']
        };
    }
    async getProperty(mlsNumber, boardId) {
        const pageUrl = this.buildPropertyUrl(mlsNumber, boardId);
        const defaults = {
            mlsNumber,
            url: pageUrl
        };
        const payload = {
            mlsNumber,
            boardId: boardId || this.config.eventsCollection.defaultBoardId
        };
        const { error, value } = listingsSingleSchema.validate(payload);
        if (error) {
            debug('[getProperty] error %O', error);
            return defaults;
        }
        try {
            const data = await this.repliers.listings.single({
                ...value
            });
            return {
                ...defaults,
                ...this.mapRplPropertyToBoss(data)
            };
        }
        catch (err) {
            debug('[getProperty] error %O', err);
            return defaults;
        }
    }
    addressShort(address) {
        const { streetNumber, streetName, streetSuffix, unitNumber } = address;
        const formattedUnitNumber = unitNumber ? `#${unitNumber} - ` : '';
        const formattedStreetNumber = this.sanitizedStreetNumber(streetNumber);
        return `${formattedUnitNumber + formattedStreetNumber} ${this.capitalize(streetName)} ${streetSuffix}`;
    }
    sanitizedStreetNumber(streetNumber) {
        if (streetNumber === '00' || streetNumber === '0' || !streetNumber)
            return '';
        return streetNumber;
    }
    capitalize(str) {
        return str.toLowerCase().replace(/\b\w/g, (l) => l.toUpperCase());
    }
    mapRplPropertySearchToBoss(propertySearch) {
        return {
            // @ts-expect-error bad type? class is an array
            type: propertySearch['class'].join(','),
            neighborhood: propertySearch['neighborhoods'],
            city: propertySearch['cities']?.join(','),
            state: propertySearch['areas']?.join(','),
            // not sure about this one
            minPrice: propertySearch['minPrice'],
            maxPrice: propertySearch['maxPrice'],
            minBedrooms: propertySearch['minBeds'],
            maxBedrooms: propertySearch['maxBeds'],
            minBathrooms: propertySearch['minBaths'],
            maxBathrooms: propertySearch['maxBaths']
            // code?: string[]; // completely no idea about this one
        };
    }
    async getAgent(agentId) {
        const agent = await this.agentsService.get(agentId);
        if (agent.externalId) {
            return {
                assignedUserId: +agent.externalId
            };
        }
        const agentName = `${agent.fname} ${agent.lname}`;
        const { users } = await this.bossService.getUsers({
            name: agentName
        });
        return users[0]
            ? {
                assignedUserId: users[0].id
            }
            : {};
    }
    getSellIntentionTag(estimate) {
        const tagsMap = {
            asap: 'Sell ASAP',
            '3months': 'Sell in 1-3 Months',
            '6months': 'Sell in 3-6 Months',
            '12months': 'Sell in 6-12 Months',
            other: 'Sell just Curious'
        };
        const sellingTimeline = estimate.data?.salesIntentions
            ?.sellingTimeline;
        const intentionTag = tagsMap[sellingTimeline];
        return intentionTag ? [intentionTag] : [];
    }
    getEstimateUrl(responseBody) {
        if (this.isEstimateModel(responseBody)) {
            const useUlid = this.config.eventsCollection.estimateUrl.includes('[ULID]');
            const value = useUlid
                ? responseBody.ulid
                : responseBody.estimateId.toString();
            const key = useUlid ? '[ULID]' : '[ESTIMATE_ID]';
            return this.config.eventsCollection.estimateUrl.replace(key, value || '');
        }
        return null;
    }
    isEstimateModel(body) {
        return typeof body === 'object' && body !== null && 'estimate' in body;
    }
    stringifyIfSet(value) {
        return typeof value === 'undefined' || value === null
            ? undefined
            : value.toString();
    }
    formatPrice(price) {
        if (typeof price !== 'number' || isNaN(price)) {
            return 'unknown price';
        }
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: 'USD',
            notation: 'compact'
        }).format(price);
    }
}
//# sourceMappingURL=baseEventCollectionSelector.js.map