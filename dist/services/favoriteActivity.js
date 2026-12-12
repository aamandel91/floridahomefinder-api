import { listingUrl } from './leadActivity.js';
/**
 * Favorite-added activity (Ruuster `lead.favorite` parity).
 *
 * Every save/favorite button on the site (listing-page heart, card heart,
 * gallery star, ad blocks) funnels through POST /api/auth/site-favorites,
 * so firing the event here — server-side — covers all of them and cannot
 * be dropped by ad blockers. The old client-side pixel call on the listing
 * page was removed to avoid double counting.
 */
/** Pure activity builder — exported for tests. */
export function buildFavoriteActivity(input) {
    return {
        email: input.email,
        eventType: 'saved_property',
        ruusterEvent: 'lead.favorite',
        tags: ['Website Saved Property'],
        property: {
            mlsNumber: input.mlsNumber,
            ...(input.address ? { address: input.address } : {}),
            ...(typeof input.price === 'number' ? { price: input.price } : {}),
            ...(listingUrl(input.mlsNumber)
                ? { url: listingUrl(input.mlsNumber) }
                : {}),
        },
        metadata: {
            source: 'website_favorite',
        },
    };
}
//# sourceMappingURL=favoriteActivity.js.map