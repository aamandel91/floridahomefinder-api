declare const router: import("express-serve-static-core").Router;
declare const CTA_KEY = "cta_settings";
declare const DEFAULT_CTA_SETTINGS: {
    homeEvalBanner: {
        enabled: boolean;
        eyebrow: string;
        title: string;
        subtitle: string;
        buttonLabel: string;
        buttonUrl: string;
        pages: {
            home: boolean;
            area: boolean;
            city: boolean;
            club: boolean;
            property: boolean;
        };
    };
    searchCtaCard: {
        enabled: boolean;
        ctas: {
            eyebrow: string;
            headline: string;
            sub: string;
            buttonLabel: string;
            buttonUrl: string;
        }[];
    };
    mortgagePartner: {
        enabled: boolean;
        companyName: string;
        nmlsNumber: string;
        logoUrl: string;
        tagline: string;
        ctaLabel: string;
        ctaUrl: string;
        crmUserId: string;
    };
    insurancePartner: {
        enabled: boolean;
        companyName: string;
        licenseNumber: string;
        logoUrl: string;
        tagline: string;
        ctaLabel: string;
        ctaUrl: string;
    };
    agentCta: {
        enabled: boolean;
        name: string;
        phone: string;
        email: string;
        brokerage: string;
        photoUrl: string;
    };
};
declare const LINK_SETTINGS_KEY = "link_settings";
/**
 * All link types that can be independently enabled / disabled.
 *
 * sections   — controls whole page-type groups (affects robots + sitemaps too)
 * propertyTypes — per-slug toggles for /{city}/{slug} subtype pages
 */
export declare const DEFAULT_LINK_SETTINGS: {
    readonly sections: {
        readonly areas: true;
        readonly clubs: true;
        readonly neighborhoods: true;
        readonly zipCodes: true;
        readonly cities: true;
        readonly marketStats: true;
        readonly blogs: true;
        readonly relatedReading: true;
        readonly popularSearches: true;
        readonly browseByType: true;
        readonly quickActions: true;
    };
    readonly propertyTypes: {
        readonly 'single-family-homes': true;
        readonly condos: true;
        readonly townhomes: true;
        readonly 'multi-family': true;
        readonly rentals: true;
        readonly land: true;
        readonly luxury: true;
        readonly waterfront: true;
        readonly 'ocean-access': true;
        readonly 'country-club': true;
        readonly 'pool-homes': true;
        readonly 'new-construction': true;
        readonly 'gated-communities': true;
        readonly '55-plus': true;
        readonly 'one-story': true;
        readonly 'two-story': true;
        readonly 'one-acre-plus': true;
        readonly 'pet-friendly-condos': true;
        readonly 'no-hoa': true;
        readonly 'fha-approved': true;
        readonly 'va-approved': true;
        readonly foreclosures: true;
    };
};
export type LinkSettings = {
    sections: Record<string, boolean>;
    propertyTypes: Record<string, boolean>;
};
declare const CUSTOM_LINK_SECTIONS_KEY = "custom_link_sections";
export default router;
export { DEFAULT_CTA_SETTINGS, CTA_KEY, DEFAULT_LINK_SETTINGS as DEFAULT_LINK_SETTINGS_EXPORT, LINK_SETTINGS_KEY, CUSTOM_LINK_SECTIONS_KEY };
//# sourceMappingURL=publicSettings.d.ts.map