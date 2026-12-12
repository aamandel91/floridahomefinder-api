import { Document, Model } from 'mongoose';
export interface ISiteUser extends Document {
    email: string;
    name?: string;
    phone?: string;
    /** Call/text preference chosen on the registration phone step (item 29). */
    contactPreference?: 'call' | 'text';
    /** How the account was created: 'email' | 'google' | 'facebook'. */
    authProvider?: string;
    passwordHash?: string;
    passwordChangedAt?: Date;
    passwordResetTokenHash?: string;
    passwordResetExpires?: Date;
    favorites: unknown[];
    searchHistory: unknown[];
    repliersClientId?: number;
    /** Last time a "Website Return Visit" CRM activity fired for this user (24h dedupe). */
    lastReturnVisitAt?: Date;
    /**
     * Last recorded on-site activity (login, listing view, favorite) — the
     * baseline for the "Reengaged Buyer" 14-day-quiet rule.
     */
    lastActivityAt?: Date;
    createdAt: Date;
    updatedAt: Date;
}
export declare const SiteUserModel: Model<ISiteUser>;
//# sourceMappingURL=SiteUser.d.ts.map