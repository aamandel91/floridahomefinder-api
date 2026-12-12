export type AssistantHistoryMessage = {
    role: 'user' | 'assistant';
    content: string;
};
export type AssistantChatResult = {
    message: string;
    nlpId?: string;
    searchSummary?: string;
    /** Repliers NLP → listings query params for the frontend search filters. */
    searchParams?: Record<string, string | string[]>;
    viewAllPath?: string;
    matchCount?: number | null;
};
export declare function runAssistantChat(input: {
    message: string;
    nlpId?: string;
    history?: AssistantHistoryMessage[];
}): Promise<AssistantChatResult>;
//# sourceMappingURL=aiAssistant.d.ts.map