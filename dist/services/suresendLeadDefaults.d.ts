/** Tags that qualify a contact for the standard website buyer automation/drip. */
export declare const BUYER_DRIP_TRIGGER_TAGS: Set<string>;
export type PersonLeadRoutingState = {
    stage?: string;
    assignedUserId?: string;
};
export declare function readPersonLeadRoutingState(raw: Record<string, unknown> | undefined): PersonLeadRoutingState;
/**
 * Fill default stage and assignee without overwriting explicit input or existing CRM values.
 */
export declare function mergeLeadRoutingFields(opts: {
    isNew: boolean;
    inputAssignedUserId?: string;
    existing?: PersonLeadRoutingState;
    defaultStage: string;
    defaultAssignedUserId?: string;
}): {
    assignedUserId?: string;
    stage?: string;
};
export declare function shouldEnrollBuyerAutomation(tags: string[], automationId: string): boolean;
//# sourceMappingURL=suresendLeadDefaults.d.ts.map