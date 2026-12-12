export type SureSendUser = {
    id: string;
    firstName: string;
    lastName: string;
    email?: string;
    phone?: string;
    role?: string;
    roleType?: {
        id: string;
        name: string;
    };
};
export type ViewedListing = {
    mlsNumber?: string;
    address?: string;
    price?: number;
    propertyType?: string;
    viewedAt?: string;
};
export type SureSendLeadInput = {
    name?: string;
    firstName?: string;
    lastName?: string;
    email: string;
    phone?: string;
    message?: string;
    formType?: string;
    source?: string;
    tags?: string[];
    assignedUserId?: string;
    propertyAddress?: string;
    mlsNumber?: string;
    customFields?: Record<string, string | number | boolean>;
    consentText?: string;
    consentPolicyDate?: string;
    intent?: 'lead' | 'identify';
    trafficType?: string;
    utm?: {
        source?: string;
        medium?: string;
        campaign?: string;
        content?: string;
        term?: string;
    };
    /** Google Ads click IDs (90-day first-party cookie) for offline conversions. */
    gclid?: string;
    gbraid?: string;
    wbraid?: string;
    viewedListings?: ViewedListing[];
    /** CRM note body — subject is always "Website session". */
    websiteSessionNote?: string;
};
/** Exported for unit tests (formType → tag mapping, incl. Zillow-parity tags). */
export declare function resolveTags(input: SureSendLeadInput): string[];
export declare function nextBusinessDay(): string;
export declare function listUsers(): Promise<SureSendUser[]>;
/** Apply one click tag to an existing person. Does not create or rename anyone. */
export declare function applyClickTag(email: string, tag: string): Promise<{
    applied: boolean;
}>;
/** Find a person's SureSend id by email. Null when no match. */
export declare function findPersonIdByEmail(email: string): Promise<string | null>;
export type SureSendActivityProperty = {
    mlsNumber?: string;
    address?: string;
    price?: number;
    propertyType?: string;
};
export declare function createEventRaw(input: {
    type: string;
    personId?: string;
    email?: string;
    property?: SureSendActivityProperty;
    metadata?: Record<string, string | number | boolean>;
}): Promise<unknown>;
export declare function applyTagsToPerson(personId: string, tags: string[]): Promise<void>;
export declare function removeTagsFromPerson(personId: string, tags: string[]): Promise<void>;
export declare function createNoteForPerson(personId: string, subject: string, body: string): Promise<void>;
export type SureSendActivityTaskType = 'call' | 'email' | 'todo' | 'follow_up';
export declare function createTaskForPerson(personId: string, name: string, type: SureSendActivityTaskType, dueDateTime?: string): Promise<void>;
export declare function syncLead(raw: SureSendLeadInput): Promise<{
    personId: string;
    submissionId: string;
}>;
//# sourceMappingURL=suresend.d.ts.map