import { Document, Model } from 'mongoose';
export interface IVTour extends Document {
    vtourId: string;
    ownerId?: string;
    data: Record<string, unknown>;
    createdAt: Date;
    updatedAt: Date;
}
export declare const VTourModel: Model<IVTour>;
//# sourceMappingURL=VTour.d.ts.map