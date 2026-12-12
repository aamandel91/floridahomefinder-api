import mongoose, { Document, Model } from 'mongoose';
export type ClubRevisionSource = 'mcp' | 'admin';
export interface IClubRevision extends Document {
    clubId: mongoose.Types.ObjectId;
    slug: string;
    actor: string;
    source: ClubRevisionSource;
    snapshot: Record<string, unknown>;
    createdAt: Date;
}
export declare const ClubRevisionModel: Model<IClubRevision>;
//# sourceMappingURL=ClubRevision.d.ts.map