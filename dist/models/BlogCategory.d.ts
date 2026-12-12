import { Document, Model } from 'mongoose';
export interface IBlogCategory extends Document {
    name: string;
    slug: string;
    description?: string;
    usageCount: number;
    createdAt: Date;
}
export declare const BlogCategoryModel: Model<IBlogCategory>;
//# sourceMappingURL=BlogCategory.d.ts.map