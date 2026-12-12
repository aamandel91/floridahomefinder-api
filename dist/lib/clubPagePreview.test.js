import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildClubPagePreview } from './clubPagePreview.js';
describe('buildClubPagePreview', () => {
    it('includes FAQ JSON-LD and scrubs bracket placeholders from HTML', () => {
        const club = {
            id: '1',
            areaId: 'a',
            cityId: 'a',
            name: 'Test Club',
            slug: 'test-club',
            description: null,
            imageUrl: null,
            guideContent: null,
            guideTitle: null,
            amenities: [],
            boundary: null,
            excludeBoundary: null,
            repliersFilters: { city: ['Boca Raton'] },
            featured: false,
            orderIndex: 0,
            status: 'draft',
            metaTitle: null,
            metaDescription: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            faqs: [{ question: 'Is membership required?', answer: 'Yes, equity membership.' }],
            aiSummary: 'Established [Year] — should be scrubbed.',
        };
        const preview = buildClubPagePreview(club, { name: 'Boca Raton', slug: 'boca-raton' });
        assert.equal(preview.sectionsVisible.faqs, true);
        assert.equal(preview.jsonLd.length, 3);
        assert.match(preview.html, /application\/ld\+json/);
        assert.doesNotMatch(preview.html, /\[Year\]/);
        assert.match(preview.canonicalUrl, /\/boca-raton\/test-club$/);
    });
});
//# sourceMappingURL=clubPagePreview.test.js.map