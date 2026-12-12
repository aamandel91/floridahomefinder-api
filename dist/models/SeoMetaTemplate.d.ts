import { Document, Model } from 'mongoose';
export interface ISeoMetaTemplate extends Document {
    pageType: string;
    titleTemplate: string;
    descriptionTemplate: string;
    enabled: boolean;
    updatedAt: Date;
    updatedByUserId?: string;
}
export declare const DEFAULT_SEO_TEMPLATES: Array<{
    pageType: string;
    titleTemplate: string;
    descriptionTemplate: string;
}>;
export declare const SeoMetaTemplateModel: Model<ISeoMetaTemplate>;
export declare function seedDefaultSeoMetaTemplates(): Promise<void>;
//# sourceMappingURL=SeoMetaTemplate.d.ts.map