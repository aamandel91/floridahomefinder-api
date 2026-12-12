import { Document, Model } from 'mongoose';
export interface IBlogTag extends Document {
    name: string;
    slug: string;
    usageCount: number;
    createdAt: Date;
}
export declare const BlogTagModel: Model<IBlogTag>;
//# sourceMappingURL=BlogTag.d.ts.map