/**
 * FLORIDA COUNTRY CLUB HOMES backend tenant — the default brand.
 *
 * Currently identical to Florida Home Finder EXCEPT brand.siteName,
 * brand.domain, brand.domainDisplay, and brand.siteUrl. Mirrors the brand
 * fields of the frontend src/configs/tenants/countryclub.ts. Shape is defined
 * by BackendTenantConfig in ../tenant.config.ts. Edit this file to customize
 * the country club backend values. Selected via APP_TENANT=countryclub.
 */
export const tenant = {
    brand: {
        siteName: 'Florida Country Club Homes',
        teamName: 'The Mandel Team',
        leaderName: 'Andy Mandel',
        leaderYearsExperience: 14,
        brokerage: 'eXp Realty',
        brokerageLuxury: 'eXp Luxury',
        domain: 'floridacountryclubhomes.com',
        domainDisplay: 'FloridaCountryClubHomes.com',
        siteUrl: 'https://floridacountryclubhomes.com'
    },
    crmSite: 'MandelTeam',
    contact: {
        notificationsEmail: 'notifications@floridacountryclubhomes.com',
        // No SendGrid Inbound Parse subdomain exists for the country club brand,
        // so we use the bare real domain (routes to a real mailbox) rather than an
        // unconfigured reply.* host. Reply-To is built as reply[+token]@<this>.
        inboundReplyDomain: 'mandelteam.com',
        fallbackAgentEmail: 'andy@mandelteam.com'
    },
    repliers: {
        agentId: parseInt(process.env['REPLIERS_AGENT_ID'] || '0'),
        baseUrl: process.env['REPLIERS_BASE_URL'] || 'https://api.repliers.io',
        csrUrl: process.env['REPLIERS_CSR_URL'] || 'https://csr-api.repliers.io'
    },
    siteScope: {
        listingFilter: 'club-communities-only',
        subTypes: [
            'single-family-homes',
            'condos',
            'townhomes',
            'luxury',
            'waterfront',
            'pool-homes',
            'new-construction',
            '55-plus',
            'gated-communities',
            'one-story',
            'two-story',
        ],
        crossDomainPartner: {
            name: 'Florida Home Finder',
            url: 'https://floridahomefinder.com',
        },
    },
};
//# sourceMappingURL=countryclub.js.map