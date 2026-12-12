/**
 * Deterministic prompt → search-param mapping for the AI Assistant (SR-74).
 *
 * Repliers NLP turns a prompt into MLS params, but it silently drops or
 * loosens some criteria the assistant reply then claims were applied:
 *   - "A-rated schools" produced no school filter at all
 *   - "5th floor or higher condos" produced only the condo class
 *   - "Pending homes" produced `status=U` with no `lastStatus`, which mixes
 *     pending, sold and expired listings
 *
 * These helpers run on the user's original prompt after the NLP call and
 * pin every named criterion to a real parameter. They are pure (no I/O) so
 * they can be unit-tested without the Repliers/OpenAI clients.
 */
export type PromptQueryParams = Record<string, unknown>;
/** Repliers raw.EntryLevel "at least N": gte: is ignored, so exclude 0..N-1 + null. */
export declare function entryLevelAtLeast(minFloor: number): string[];
/**
 * Return a copy of `queryParams` with every filter named in `prompt` mapped
 * to a real parameter. Existing NLP values win except for status, where a
 * named pending/sold intent must narrow the loose `status=U` NLP returns.
 */
export declare function applyPromptFilters(prompt: string, queryParams: PromptQueryParams): PromptQueryParams;
/**
 * Human labels for the parameters actually being sent. The assistant reply
 * may only claim criteria that appear here (SR-74).
 */
export declare function describeAppliedFilters(params: Record<string, string | string[]>): string[];
//# sourceMappingURL=aiAssistantPromptFilters.d.ts.map