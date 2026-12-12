export type JsonLdObject = Record<string, unknown>;
export declare function breadcrumbSchema(items: Array<{
    name: string;
    url: string;
}>): JsonLdObject;
export declare function placeSchema(params: {
    cityName: string;
    state?: string;
    lat?: number;
    lng?: number;
    url: string;
    name?: string;
    streetAddress?: string;
}): JsonLdObject;
export declare function faqSchema(faqs: Array<{
    question: string;
    answer: string;
}>): JsonLdObject;
//# sourceMappingURL=clubStructuredData.d.ts.map