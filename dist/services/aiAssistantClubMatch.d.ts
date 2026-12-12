/**
 * Map spoken club names in assistant prompts to published `clubSlug` values (SE3).
 */
export type ClubPromptHint = {
    name: string;
    slug: string;
};
/** Longest phrase first so "boca west" wins over "boca". */
export declare function clubMatchPhrases(club: ClubPromptHint): string[];
export type ClubPromptMatch = {
    slug: string;
    name: string;
    phrase: string;
};
export declare function matchClubSlugInPrompt(prompt: string, clubs: readonly ClubPromptHint[]): ClubPromptMatch | null;
export declare function applyClubSlugToSearchParams(queryParams: Record<string, unknown>, clubSlug: string): Record<string, unknown>;
//# sourceMappingURL=aiAssistantClubMatch.d.ts.map