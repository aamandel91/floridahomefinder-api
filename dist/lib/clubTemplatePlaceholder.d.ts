export declare function stringHasClubPlaceholder(value: string): boolean;
export declare function findClubPlaceholderPaths(value: unknown, path?: string): string[];
export declare function hasTemplatePlaceholder(value: string | null | undefined): boolean;
/** Same scrub the public club page applies before render. */
export declare function scrubClubPlaceholders<T extends object>(club: T): T;
export declare function assertNoClubPlaceholders(patch: Record<string, unknown>, tool?: string): void;
//# sourceMappingURL=clubTemplatePlaceholder.d.ts.map