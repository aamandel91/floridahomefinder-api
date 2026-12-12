import type { AppConfig } from '../config.js';
import type { Logger } from 'pino';
export type ApiMethod = 'POST' | 'GET' | 'DELETE' | 'PUT';
export type BossWebhooksStatus = 'Active' | unknown;
export type BossWebhookEventName = 'peopleCreated' | 'peopleUpdated' | 'peopleDeleted' | 'peopleTagsCreated' | 'peopleStageUpdated' | 'peopleRelationshipCreated' | 'peopleRelationshipUpdated' | 'peopleRelationshipDeleted' | 'notesCreated' | 'notesUpdated' | 'notesDeleted' | 'emailsCreated' | 'emailsUpdated' | 'emailsDeleted' | 'tasksCreated' | 'tasksUpdated' | 'tasksDeleted' | 'appointmentsCreated' | 'appointmentsUpdated' | 'appointmentsDeleted' | 'textMessagesCreated' | 'textMessagesUpdated' | 'textMessagesDeleted' | 'callsCreated' | 'callsUpdated' | 'callsDeleted' | 'emEventsOpened' | 'emEventsClicked' | 'emEventsUnsubscribed' | 'dealsCreated' | 'dealsUpdated' | 'dealsDeleted' | 'stageCreated' | 'stageUpdated' | 'stageDeleted' | 'eventsCreated';
export type BossCollection = 'users' | 'people' | 'webhooks';
export interface ApiRequest {
    [key: string]: unknown;
}
export interface ApiResponse {
    [key: string]: unknown;
}
export type BossCollectionResponse<Collection extends BossCollection> = ApiResponse & {
    _metadata: {
        collection: Collection;
        offset: number;
        limit: number;
        total: number;
        next: unknown | null;
        nextLink: string | null;
    };
} & {
    [key in Collection]: unknown[];
};
export interface BossEventPerson {
    id?: number;
    firstName?: string | undefined;
    lastName?: string | undefined;
    stage?: string | undefined;
    source?: string | undefined;
    sourceUrl?: string | undefined;
    contacted?: boolean | undefined;
    price?: number | undefined;
    assignedTo?: string | undefined;
    assignedLenderName?: string | undefined;
    assignedUserId?: number | undefined;
    emails?: Array<{
        value: string | undefined;
        type: string | undefined;
    }>;
    phones?: Array<{
        value?: string | undefined;
        type?: string | undefined;
    }>;
    addresses?: Array<{
        type?: string | undefined;
        street?: string | undefined;
        city?: string | undefined;
        state?: string | undefined;
        code?: string | undefined;
        country?: string | undefined;
    }>;
    tags?: string[] | undefined;
    [custom: string]: string | unknown;
}
export interface BossEventCampaign {
    source: string;
    medium?: string;
    term?: string;
    content?: string;
    campaign?: string;
}
export interface BossEventPropertySearch {
    type?: string | undefined;
    neighborhood?: string | undefined;
    city?: string | undefined;
    state?: string | undefined;
    code?: string[] | undefined;
    minPrice?: number | undefined;
    maxPrice?: number | undefined;
    minBedrooms?: number | undefined;
    maxBedrooms?: number | undefined;
    minBathrooms?: number | undefined;
    maxBathrooms?: number | undefined;
}
export interface BossEventProperty {
    street?: string | undefined;
    city?: string | undefined;
    state?: string | undefined;
    code?: string | undefined;
    mlsNumber?: string | undefined;
    price?: number | undefined;
    forRent?: boolean | undefined;
    url?: string | undefined;
    type?: string | undefined;
    bedrooms?: string | undefined;
    bathrooms?: string | undefined;
    area?: string | undefined;
    lot?: string | undefined;
}
export interface BossEventEstimatedProperty {
    address: string;
    style: string;
    type: string;
    yearBuilt: string | undefined;
    sqft: string | undefined;
    bedrooms: string | undefined;
    bathrooms: string | undefined;
    garageSpaces: string | undefined;
}
export type BossEventType = 'Registration' | 'Inquiry' | 'Seller Inquiry' | 'Property Inquiry' | 'General Inquiry' | 'Viewed Property' | 'Saved Property' | 'Visited Website' | 'Incoming Call' | 'Unsubscribed' | 'Property Search' | 'Saved Property Search' | 'Visited Open House' | 'Visited Website - Estimate' | 'Viewed Page';
export interface BossEventsCreateRequest extends ApiRequest {
    source?: string | undefined;
    system?: string | undefined;
    type?: BossEventType | undefined;
    message?: string | undefined;
    description?: string | undefined;
    person?: BossEventPerson | undefined;
    property?: BossEventProperty | undefined;
    propertySearch?: BossEventPropertySearch | undefined;
    campaign?: BossEventCampaign | undefined;
    pageTitle?: string | undefined;
    pageUrl?: string | undefined;
    pageReferrer?: string | undefined;
    pageDuration?: number | undefined;
    occurredAt?: string | undefined;
    ignoreDefaultTags?: boolean | undefined;
}
export interface BossNoteCreateRequest extends ApiRequest {
    personId?: number | undefined;
    clientId?: number | undefined;
    subject: string;
    body: string;
    isHtml: boolean;
}
export interface BossEventsCreateResponse extends ApiResponse {
}
export interface BossUsersGetRequest extends ApiRequest {
    limit?: number;
    offset?: number;
    sort?: string;
    role?: string;
    name?: string;
    email?: string;
    fields?: string;
    includeDeleted?: boolean;
}
export interface BossUsersGetResponse extends BossCollectionResponse<'users'> {
    users: Array<{
        id: number;
        created: string;
        updated: string;
        name: string;
        firstName: string;
        lastName: string;
        email: string;
        phone: string;
        role: string;
        status: string;
        timezone: string;
        beta: boolean;
        picture: Record<string, string>;
        pauseLeadDistribution: boolean;
        lastSeenIos: null | string;
        lastSeenAndroid: null | string;
        lastSeenFub2: string;
        canExport: boolean;
        canCreateApiKeys: boolean;
        isOwner: boolean;
        groups: Array<{
            id: number;
            name: string;
        }>;
        teamIds: number[];
        teamLeaderOf: unknown[];
        leadEmailAddress: string;
    }>;
}
export type CustomBossField = `custom${string}`;
export type CustomPeopleFields = {
    customPolsinelloAVM?: string | undefined;
    customAuthType?: string | undefined;
} & Record<CustomBossField, string | undefined>;
export type BossPeopleSingle = {
    id: number;
    created: string;
    updated: string;
    createdVia: string;
    lastActivity: string;
    name: string;
    firstName: string;
    lastName: string;
    stage: string;
    source: string;
    sourceUrl: string;
    contacted: number;
    price: number;
    timeFrameId: number;
    assignedLenderId: number | null;
    assignedLenderName: string | null;
    assignedUserId: number | null | undefined;
    assignedTo: string;
    collaborators: Array<{
        id: number;
        name: string;
        assigned: boolean;
        role: string;
    }>;
    emails: Array<{
        type: string;
        value: string;
        status: 'Valid' | string;
        isPrimary: BossNumericBoolean;
    }>;
    phones: Array<{
        value: string;
        type: string;
        status: 'Valid' | string;
        isPrimary: BossNumericBoolean;
        normalized: string;
        isLandline: boolean;
        isOnboardingNumber: boolean;
    }>;
    picture: Record<string, string> | null;
    addresses: Array<unknown>;
    tags: string[];
} & CustomPeopleFields;
export type BossNumericBoolean = 1 | 0;
export type BossContactStatus = 'Valid' | 'Invalid';
export type BossPeopleSort = 'id' | 'created' | 'updated' | 'name' | 'firstName' | 'lastName' | 'price' | 'stage' | 'lastActivity' | 'lastCommunication' | 'lastReceivedEmail' | 'lastSentEmail' | 'lastEmail' | 'emailsReceived' | 'emailsSent' | 'lastIncomingCall' | 'lastOutgoingCall' | 'lastCall' | 'firstCall' | 'callsIncoming' | 'callsOutgoing' | 'callsDuration' | 'lastReceivedText' | 'lastSentText' | 'lastText' | 'lastLeadActivity' | 'lastEmEventActivity' | 'lastIdxVisit' | 'textsReceived' | 'textsSent' | 'propertiesViewed' | 'propertiesSaved' | 'pagesViewed' | 'nextTask';
export interface BossPeopleGetRequest extends ApiRequest {
    id?: string | number[];
    sort?: BossPeopleSort;
    limit?: number;
    offset?: number;
    fields?: string;
    lastActivityAfter?: string;
    lastActivityBefore?: string;
    name?: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    stage?: string;
    source?: string;
    assignedTo?: string;
    assignedUserId?: number;
    assignedLenderId?: number;
    assignedLenderName?: string;
    contacted?: boolean;
    priveAbove?: number;
    priveBelow?: number;
    smartListId?: number;
    includeTrash?: boolean;
    includeUnclaimed?: boolean;
    tags?: string;
    [custom: `custom${string}`]: string | undefined;
}
export interface BossWebhooksSingle<Event extends BossWebhookEventName = BossWebhookEventName> {
    id: number;
    status: BossWebhooksStatus;
    event: Event;
    url: string;
}
export interface BossPeopleGetResponse extends BossCollectionResponse<'people'> {
    people: Array<BossPeopleSingle>;
}
export interface BossWebhooksCreateRequest<Event extends BossWebhookEventName> extends ApiRequest {
    event: Event;
    url: string;
}
export interface BossWebookCreateResponse<Event extends BossWebhookEventName> extends ApiResponse, BossWebhooksSingle<Event> {
}
export interface BossWebhooksListResponse extends BossCollectionResponse<'webhooks'> {
    webhooks: Array<BossWebhooksSingle>;
}
export default class BossService {
    private config;
    private loggerGlobal;
    private axios;
    private isEnabled;
    constructor(config: AppConfig, loggerGlobal: Logger);
    private request;
    eventsCreate(params: BossEventsCreateRequest): Promise<BossEventsCreateResponse>;
    noteCreate(params: BossNoteCreateRequest): Promise<never>;
    getUsers(params: BossUsersGetRequest): Promise<BossUsersGetResponse>;
    getPeople(params: BossPeopleGetRequest): Promise<BossPeopleGetResponse>;
    webhookCreate<Event extends BossWebhookEventName>(params: BossWebhooksCreateRequest<Event>): Promise<BossWebookCreateResponse<Event>>;
    webhookRemove(id: number): Promise<unknown>;
    webhookList(): Promise<BossWebhooksListResponse>;
    peopleUpdate(id: string, params: Partial<BossPeopleSingle>): Promise<unknown>;
    static getPrimaryEmail(emails: BossPeopleSingle['emails']): {
        type: string;
        value: string;
        status: "Valid" | string;
        isPrimary: BossNumericBoolean;
    };
    static getPrimaryPhone(phones: BossPeopleSingle['phones']): {
        value: string;
        type: string;
        status: "Valid" | string;
        isPrimary: BossNumericBoolean;
        normalized: string;
        isLandline: boolean;
        isOnboardingNumber: boolean;
    };
    static checkTags(person: BossPeopleSingle, config_tags: string): boolean;
}
//# sourceMappingURL=boss.d.ts.map