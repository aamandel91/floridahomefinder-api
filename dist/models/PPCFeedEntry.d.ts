import { Document, Model } from 'mongoose';
export interface IPPCFeedEntry extends Document {
    key: string;
    label: string;
    url: string;
    path: string;
    city?: string;
    neighborhood?: string;
    subType?: string;
    filters: Record<string, unknown>;
    feedName: string;
    listingCount?: number;
    createdAt: Date;
    updatedAt: Date;
}
export declare const PPCFeedEntryModel: Model<IPPCFeedEntry>;
//# sourceMappingURL=PPCFeedEntry.d.ts.map