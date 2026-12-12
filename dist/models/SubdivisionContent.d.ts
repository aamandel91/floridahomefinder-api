import { Schema, type InferSchemaType } from 'mongoose';
/**
 * Rich page content for one curated subdivision / community label.
 *
 * Keyed by `slug` (NOT by group id): the curation rebuild wipes and
 * recreates mls_subdivision_groups, but the slug derives from the label,
 * so content survives rebuilds as long as the label stays the same.
 *
 * Hierarchy: a subdivision belongs to exactly one club, which belongs to one
 * city. The public page is `/{city}/{club}/{subdivision-slug}`. `clubId` is
 * the parent link; `cities[]` mirrors the curation group's city list so the
 * search-page picker can still show the chip under each city.
 *
 * The public page renders the club-style rich layout when a published
 * document exists, and the enhanced default layout otherwise.
 */
declare const SubdivisionContentSchema: Schema<any, import("mongoose").Model<any, any, any, any, any, any>, {}, {}, {}, {}, {
    timestamps: true;
    collection: string;
}, {
    status: "draft" | "published";
    label: string;
    slug: string;
    amenities: string[];
    cities: string[];
    featured: boolean;
    orderIndex: number;
    description?: string;
    metaTitle?: string;
    metaDescription?: string;
    updatedBy?: string;
    imageUrl?: string;
    guideContent?: string;
    guideTitle?: string;
    boundary?: any;
    excludeBoundary?: any;
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<{
    status: "draft" | "published";
    label: string;
    slug: string;
    amenities: string[];
    cities: string[];
    featured: boolean;
    orderIndex: number;
    description?: string;
    metaTitle?: string;
    metaDescription?: string;
    updatedBy?: string;
    imageUrl?: string;
    guideContent?: string;
    guideTitle?: string;
    boundary?: any;
    excludeBoundary?: any;
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps>, {}, import("mongoose").MergeType<import("mongoose").DefaultSchemaOptions, {
    timestamps: true;
    collection: string;
}>> & import("mongoose").FlatRecord<{
    status: "draft" | "published";
    label: string;
    slug: string;
    amenities: string[];
    cities: string[];
    featured: boolean;
    orderIndex: number;
    description?: string;
    metaTitle?: string;
    metaDescription?: string;
    updatedBy?: string;
    imageUrl?: string;
    guideContent?: string;
    guideTitle?: string;
    boundary?: any;
    excludeBoundary?: any;
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps> & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}>;
export type SubdivisionContentDoc = InferSchemaType<typeof SubdivisionContentSchema> & {
    _id: {
        toString(): string;
    };
};
export declare const SubdivisionContentModel: import("mongoose").Model<{
    status: "draft" | "published";
    label: string;
    slug: string;
    amenities: string[];
    cities: string[];
    featured: boolean;
    orderIndex: number;
    description?: string;
    metaTitle?: string;
    metaDescription?: string;
    updatedBy?: string;
    imageUrl?: string;
    guideContent?: string;
    guideTitle?: string;
    boundary?: any;
    excludeBoundary?: any;
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps, {}, {}, {}, import("mongoose").Document<unknown, {}, {
    status: "draft" | "published";
    label: string;
    slug: string;
    amenities: string[];
    cities: string[];
    featured: boolean;
    orderIndex: number;
    description?: string;
    metaTitle?: string;
    metaDescription?: string;
    updatedBy?: string;
    imageUrl?: string;
    guideContent?: string;
    guideTitle?: string;
    boundary?: any;
    excludeBoundary?: any;
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps, {}, {
    timestamps: true;
    collection: string;
}> & {
    status: "draft" | "published";
    label: string;
    slug: string;
    amenities: string[];
    cities: string[];
    featured: boolean;
    orderIndex: number;
    description?: string;
    metaTitle?: string;
    metaDescription?: string;
    updatedBy?: string;
    imageUrl?: string;
    guideContent?: string;
    guideTitle?: string;
    boundary?: any;
    excludeBoundary?: any;
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}, Schema<any, import("mongoose").Model<any, any, any, any, any, any>, {}, {}, {}, {}, {
    timestamps: true;
    collection: string;
}, {
    status: "draft" | "published";
    label: string;
    slug: string;
    amenities: string[];
    cities: string[];
    featured: boolean;
    orderIndex: number;
    description?: string;
    metaTitle?: string;
    metaDescription?: string;
    updatedBy?: string;
    imageUrl?: string;
    guideContent?: string;
    guideTitle?: string;
    boundary?: any;
    excludeBoundary?: any;
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<{
    status: "draft" | "published";
    label: string;
    slug: string;
    amenities: string[];
    cities: string[];
    featured: boolean;
    orderIndex: number;
    description?: string;
    metaTitle?: string;
    metaDescription?: string;
    updatedBy?: string;
    imageUrl?: string;
    guideContent?: string;
    guideTitle?: string;
    boundary?: any;
    excludeBoundary?: any;
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps>, {}, import("mongoose").MergeType<import("mongoose").DefaultSchemaOptions, {
    timestamps: true;
    collection: string;
}>> & import("mongoose").FlatRecord<{
    status: "draft" | "published";
    label: string;
    slug: string;
    amenities: string[];
    cities: string[];
    featured: boolean;
    orderIndex: number;
    description?: string;
    metaTitle?: string;
    metaDescription?: string;
    updatedBy?: string;
    imageUrl?: string;
    guideContent?: string;
    guideTitle?: string;
    boundary?: any;
    excludeBoundary?: any;
    clubId?: import("mongoose").Types.ObjectId;
} & import("mongoose").DefaultTimestampProps> & {
    _id: import("mongoose").Types.ObjectId;
} & {
    __v: number;
}>>;
export {};
//# sourceMappingURL=SubdivisionContent.d.ts.map