/**
 * Keep in sync with frontend `src/utils/clubs/livingGuideBlocks.ts`.
 * Question-style H3 blocks that compose into club `guideContent`.
 */
export interface LivingGuideBlocks {
    lifestyle: string;
    homes: string;
    nearby: string;
}
export declare const emptyLivingGuideBlocks: () => LivingGuideBlocks;
/** Short display name for H3s that drop “Country Club” / “Club”. */
export declare function shortClubLabel(clubName: string): string;
export declare function livingGuideHeadings(clubName: string): Record<keyof LivingGuideBlocks, string>;
/** Build stored guide HTML with question-style H3s (pros/cons/best-for stay separate fields). */
export declare function composeLivingGuideContent(blocks: LivingGuideBlocks, clubName: string): string;
/**
 * Split stored guide HTML back into the three admin editors.
 * Matches our H3 question stems; otherwise puts the whole guide in `lifestyle`.
 */
export declare function splitLivingGuideContent(html: string | null | undefined, _clubName?: string): LivingGuideBlocks;
//# sourceMappingURL=livingGuideBlocks.d.ts.map