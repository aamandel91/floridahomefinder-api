import mongoose, { Document, Model } from 'mongoose';
export type BlogStatus = 'draft' | 'published';
export interface IBlogSuggestedTags {
    cities?: string[];
    neighborhoods?: string[];
    counties?: string[];
    topics?: string[];
    audience?: string[];
    seasonality?: string[];
    reasoning?: string;
    model?: string;
    ran_at?: string;
    input_tokens?: number;
    output_tokens?: number;
    truncated?: boolean;
    input_size_bytes?: number;
    ok?: boolean;
    error?: string;
}
export interface IBlog extends Document {
    slug: string;
    title: string;
    description: string;
    content: string;
    featuredImageUrl?: string;
    featuredImageCloudinaryId?: string;
    authorEmail: string;
    status: BlogStatus;
    tags: string[];
    categories: string[];
    metaTitle?: string;
    metaDescription?: string;
    metaKeywords: string[];
    aiSuggestedMeta: boolean;
    aiSuggestedTags: boolean;
    suggestedTags?: IBlogSuggestedTags;
    rejectedTags: string[];
    autoTaggedAt?: Date;
    publishedAt?: Date;
    orgId?: mongoose.Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}
export declare const BlogModel: Model<IBlog>;
//# sourceMappingURL=Blog.d.ts.map