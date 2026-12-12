type CtaPartnerBlock = {
    logoUrl?: string;
};
type CtaAgentBlock = {
    photoUrl?: string;
};
export type CtaSettingsValue = {
    mortgagePartner?: CtaPartnerBlock;
    insurancePartner?: CtaPartnerBlock;
    agentCta?: CtaAgentBlock;
    [key: string]: unknown;
};
/**
 * Replace embedded base64 images with file URLs so GET /ctas stays small.
 * Returns { value, changed } so callers can persist a one-time migration.
 */
export declare function normalizeCtaSettingsImages(value: CtaSettingsValue): Promise<{
    value: CtaSettingsValue;
    changed: boolean;
}>;
/** Reject new saves that still embed images (admin should upload first). */
export declare function rejectEmbeddedImagesInPatch(body: CtaSettingsValue): string | null;
export {};
//# sourceMappingURL=ctaSettingsNormalize.d.ts.map