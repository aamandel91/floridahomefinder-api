import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import type MagicLinkService from './magicLink.js';
import type SendGridService from './sendgrid.js';
import type SearchesService from './searches.js';
export type CrmListingPreview = {
    mlsNumber: string;
    listPrice?: number;
    addressLine: string;
    cityLine: string;
    beds?: string | number;
    baths?: string | number;
    sqft?: string | number;
    imageUrl?: string;
    urlPath: string;
};
export type CrmSavedSearchNotifyInput = {
    email: string;
    firstName?: string;
    lastName?: string;
    fullName?: string;
    phone?: string;
    repliersClientId: number;
    searchId: number;
    searchName: string;
    /** Optional previews from the caller; otherwise we load matches from Repliers. */
    listings?: CrmListingPreview[];
};
/**
 * CRM-created saved search → lead email (magic link + listing preview).
 * Lives on the backend next to Repliers webhook listing alerts / SendGrid.
 */
export declare class CrmSavedSearchEmailService {
    private logger;
    private config;
    private sendgrid;
    private magicLink;
    private searches;
    constructor(logger: Logger, config: AppConfig, sendgrid: SendGridService, magicLink: MagicLinkService, searches: SearchesService);
    notify(input: CrmSavedSearchNotifyInput): Promise<{
        sent: boolean;
        skipped?: string;
        viewUrl?: string;
        listingCount: number;
    }>;
    private findOrCreateSiteUser;
    private loadMatches;
    private buildEmail;
}
//# sourceMappingURL=crmSavedSearchEmail.d.ts.map