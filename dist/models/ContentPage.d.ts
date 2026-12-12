import mongoose, { Document, Model } from 'mongoose';
export interface IContentModule {
    id: string;
    type: string;
    config: Record<string, unknown>;
}
export interface ISidebarSection {
    id: string;
    type: string;
    config: Record<string, unknown>;
}
export interface IContentPageContent {
    modules: IContentModule[];
    sidebar: ISidebarSection[];
}
export interface IContentPage extends Document {
    orgId: mongoose.Types.ObjectId;
    title: string;
    slug: string;
    content: IContentPageContent;
    status: string;
    featuredImageUrl?: string;
    featuredImageCloudinaryId?: string;
    isTemplate: boolean;
    templateName?: string;
    parentPageId?: mongoose.Types.ObjectId;
    category?: string;
    metaTitle?: string;
    metaDescription?: string;
    metaKeywords: string[];
    robots: string;
    customCss?: string;
    customJs?: string;
    publishedAt?: Date;
    createdAt: Date;
    updatedAt: Date;
}
export declare const ContentPageModel: Model<IContentPage>;
//# sourceMappingURL=ContentPage.d.ts.map