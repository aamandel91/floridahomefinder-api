/**
 * "Has content" gate for the City → Club → Subdivision hierarchy.
 *
 * Rule (agreed with product): a record is featured on its parent page only
 * when it is PUBLISHED **and** at least one rich field is actually filled in.
 * A published-but-empty record still renders its own page using the default
 * content, but it never takes a slot on the parent page — otherwise the home
 * page would fill with blank cards.
 */
function nonEmpty(value) {
    return typeof value === 'string' ? value.trim().length > 0 : false;
}
function nonEmptyArray(value) {
    return Array.isArray(value) && value.length > 0;
}
/** True when at least one rich content field is filled in. */
export function hasRichContent(doc) {
    return (nonEmpty(doc.description) ||
        nonEmpty(doc.guideContent) ||
        nonEmpty(doc.imageUrl) ||
        nonEmpty(doc.aiSummary) ||
        nonEmpty(doc.heroMedia?.url) ||
        nonEmptyArray(doc.highlights) ||
        nonEmptyArray(doc.videos) ||
        nonEmptyArray(doc.gallery) ||
        nonEmptyArray(doc.feeRows) ||
        nonEmptyArray(doc.amenityDetails) ||
        nonEmptyArray(doc.faqs) ||
        nonEmptyArray(doc.documents) ||
        nonEmptyArray(doc.subPages) ||
        nonEmptyArray(doc.amenities));
}
/** True when the record is published AND has rich content. */
export function isFeaturedOnParent(doc) {
    return doc.status === 'published' && hasRichContent(doc);
}
/**
 * Mongo filter fragment matching `isFeaturedOnParent` in the database, so the
 * gate can run server-side instead of loading every document first.
 */
export const FEATURED_ON_PARENT_QUERY = {
    status: 'published',
    $or: [
        { description: { $exists: true, $nin: ['', null] } },
        { guideContent: { $exists: true, $nin: ['', null] } },
        { imageUrl: { $exists: true, $nin: ['', null] } },
        { aiSummary: { $exists: true, $nin: ['', null] } },
        { 'heroMedia.url': { $exists: true, $nin: ['', null] } },
        { highlights: { $exists: true, $not: { $size: 0 } } },
        { videos: { $exists: true, $not: { $size: 0 } } },
        { gallery: { $exists: true, $not: { $size: 0 } } },
        { feeRows: { $exists: true, $not: { $size: 0 } } },
        { amenityDetails: { $exists: true, $not: { $size: 0 } } },
        { faqs: { $exists: true, $not: { $size: 0 } } },
        { documents: { $exists: true, $not: { $size: 0 } } },
        { subPages: { $exists: true, $not: { $size: 0 } } },
        { amenities: { $exists: true, $not: { $size: 0 } } },
    ],
};
//# sourceMappingURL=hasRichContent.js.map