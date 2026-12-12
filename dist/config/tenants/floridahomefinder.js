/**
 * FLORIDA HOME FINDER backend tenant.
 *
 * Mirrors the brand fields of the frontend
 * src/configs/tenants/floridahomefinder.ts. Shape is defined by
 * BackendTenantConfig in ../tenant.config.ts. Edit this file to customize
 * Florida Home Finder backend values.
 */
export const tenant = {
    brand: {
        siteName: 'Florida Home Finder',
        teamName: 'The Mandel Team',
        leaderName: 'Andy Mandel',
        leaderYearsExperience: 14,
        brokerage: 'eXp Realty',
        brokerageLuxury: 'eXp Luxury',
        domain: 'floridahomefinder.com',
        domainDisplay: 'FloridaHomeFinder.com',
        siteUrl: 'https://floridahomefinder.com'
    },
    crmSite: 'FloridaHomeFinder',
    contact: {
        notificationsEmail: 'notifications@floridacountryclubhomes.com',
        inboundReplyDomain: 'reply.floridahomefinder.com',
        fallbackAgentEmail: 'andy@mandelteam.com'
    },
    repliers: {
        agentId: parseInt(process.env['REPLIERS_AGENT_ID'] || '0'),
        baseUrl: process.env['REPLIERS_BASE_URL'] || 'https://api.repliers.io',
        csrUrl: process.env['REPLIERS_CSR_URL'] || 'https://csr-api.repliers.io'
    },
    siteScope: {
        listingFilter: 'all',
        subTypes: [
            'single-family-homes',
            'condos',
            'townhomes',
            'multi-family',
            'luxury',
            'waterfront',
            'pool-homes',
            'new-construction',
            '55-plus',
            'gated-communities',
            'no-hoa',
            'ocean-access',
            'country-club',
            'one-story',
            'two-story',
            'foreclosures',
            'one-acre-plus',
            'fha-approved',
            'va-approved',
            'pet-friendly-condos',
            'rentals',
            'land',
        ],
        crossDomainPartner: {
            name: 'Florida Country Club Homes',
            url: 'https://floridacountryclubhomes.com',
        },
    },
};
//# sourceMappingURL=floridahomefinder.js.map