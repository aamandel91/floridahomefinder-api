type Context = any;
import BossService, { BossEventPerson, BossEventProperty, BossEventPropertySearch, BossEventsCreateRequest } from '../../boss.js';
import RepliersService from '../../repliers.js';
import { type AppConfig } from '../../../config.js';
import { RplListingsSingleResponse } from '../../repliers/listings.js';
import { RplSearchesCreateDto } from '../../repliers/searches.js';
import RepliersAgents from '../../repliers/agents.js';
import { RplEstimateAddDto, RplEstimateCore } from '../../../services/repliers/estimate.js';
export type EventsCollectionPropertiesSelector = (ctx: Context) => Promise<BossEventsCreateRequest | null>;
export default class BaseEventCollectionSelector {
    protected repliers: RepliersService;
    protected agentsService: RepliersAgents;
    protected bossService: BossService;
    protected config: AppConfig;
    constructor(repliers: RepliersService, agentsService: RepliersAgents, bossService: BossService, config: AppConfig);
    getPerson(email: string, defaults?: Partial<BossEventPerson>): Promise<BossEventPerson>;
    getDefaults(ctx: Context): Promise<{
        pageReferrer: any;
        occurredAt: string;
        person: BossEventPerson;
    }>;
    buildPropertyUrl(mlsNumber: number | string, boardId?: number): string;
    mapRplPropertyToBoss(property: RplListingsSingleResponse): BossEventProperty;
    getProperty(mlsNumber: string, boardId?: number): Promise<BossEventProperty>;
    addressShort(address: RplListingsSingleResponse['address']): string;
    sanitizedStreetNumber(streetNumber: string): string;
    capitalize(str: string): string;
    mapRplPropertySearchToBoss(propertySearch: RplSearchesCreateDto): BossEventPropertySearch;
    getAgent(agentId: number): Promise<{
        assignedUserId?: number;
        assignedTo?: string;
    }>;
    getSellIntentionTag(estimate: RplEstimateAddDto): string[];
    getEstimateUrl(responseBody: unknown): string;
    isEstimateModel(body: unknown): body is RplEstimateCore;
    stringifyIfSet(value?: string | number | null): string | undefined;
    formatPrice(price?: number): string;
}
export {};
//# sourceMappingURL=baseEventCollectionSelector.d.ts.map