/**
 * "Has content" gate for the City → Club → Subdivision hierarchy.
 *
 * Rule (agreed with product): a record is featured on its parent page only
 * when it is PUBLISHED **and** at least one rich field is actually filled in.
 * A published-but-empty record still renders its own page using the default
 * content, but it never takes a slot on the parent page — otherwise the home
 * page would fill with blank cards.
 */
/** Minimal shape any gated record must satisfy. */
export interface MaybeRichContent {
    status?: string | null;
    description?: string | null;
    guideContent?: string | null;
    imageUrl?: string | null;
    aiSummary?: string | null;
    heroMedia?: {
        url?: string | null;
    } | null;
    highlights?: unknown[] | null;
    videos?: unknown[] | null;
    gallery?: unknown[] | null;
    feeRows?: unknown[] | null;
    amenityDetails?: unknown[] | null;
    faqs?: unknown[] | null;
    documents?: unknown[] | null;
    subPages?: unknown[] | null;
    amenities?: string[] | null;
}
/** True when at least one rich content field is filled in. */
export declare function hasRichContent(doc: MaybeRichContent): boolean;
/** True when the record is published AND has rich content. */
export declare function isFeaturedOnParent(doc: MaybeRichContent): boolean;
/**
 * Mongo filter fragment matching `isFeaturedOnParent` in the database, so the
 * gate can run server-side instead of loading every document first.
 */
export declare const FEATURED_ON_PARENT_QUERY: {
    readonly status: "published";
    readonly $or: readonly [{
        readonly description: {
            readonly $exists: true;
            readonly $nin: readonly ["", any];
        };
    }, {
        readonly guideContent: {
            readonly $exists: true;
            readonly $nin: readonly ["", any];
        };
    }, {
        readonly imageUrl: {
            readonly $exists: true;
            readonly $nin: readonly ["", any];
        };
    }, {
        readonly aiSummary: {
            readonly $exists: true;
            readonly $nin: readonly ["", any];
        };
    }, {
        readonly 'heroMedia.url': {
            readonly $exists: true;
            readonly $nin: readonly ["", any];
        };
    }, {
        readonly highlights: {
            readonly $exists: true;
            readonly $not: {
                readonly $size: 0;
            };
        };
    }, {
        readonly videos: {
            readonly $exists: true;
            readonly $not: {
                readonly $size: 0;
            };
        };
    }, {
        readonly gallery: {
            readonly $exists: true;
            readonly $not: {
                readonly $size: 0;
            };
        };
    }, {
        readonly feeRows: {
            readonly $exists: true;
            readonly $not: {
                readonly $size: 0;
            };
        };
    }, {
        readonly amenityDetails: {
            readonly $exists: true;
            readonly $not: {
                readonly $size: 0;
            };
        };
    }, {
        readonly faqs: {
            readonly $exists: true;
            readonly $not: {
                readonly $size: 0;
            };
        };
    }, {
        readonly documents: {
            readonly $exists: true;
            readonly $not: {
                readonly $size: 0;
            };
        };
    }, {
        readonly subPages: {
            readonly $exists: true;
            readonly $not: {
                readonly $size: 0;
            };
        };
    }, {
        readonly amenities: {
            readonly $exists: true;
            readonly $not: {
                readonly $size: 0;
            };
        };
    }];
};
//# sourceMappingURL=hasRichContent.d.ts.map