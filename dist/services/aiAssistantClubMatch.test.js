/**
 * Run: node --import tsx/esm --test src/services/aiAssistantClubMatch.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyClubSlugToSearchParams, matchClubSlugInPrompt, } from './aiAssistantClubMatch.js';
import { applyPromptFilters } from './aiAssistantPromptFilters.js';
const hints = [
    { name: 'Boca West Country Club', slug: 'boca-west-country-club' },
    { name: 'Ballenisles Country Club', slug: 'ballenisles-country-club' },
];
describe('matchClubSlugInPrompt', () => {
    it('maps Boca West in a condo price prompt', () => {
        const m = matchClubSlugInPrompt('Condos under $500k in Boca West', hints);
        assert.equal(m?.slug, 'boca-west-country-club');
    });
});
describe('applyClubSlugToSearchParams', () => {
    it('drops city/neighborhood when club scope is set', () => {
        const out = applyClubSlugToSearchParams({ city: 'Boca Raton', neighborhood: 'Boca West', maxPrice: 500_000 }, 'boca-west-country-club');
        assert.equal(out['clubSlug'], 'boca-west-country-club');
        assert.equal(out['city'], undefined);
        assert.equal(out['neighborhood'], undefined);
        assert.equal(out['maxPrice'], 500_000);
    });
});
describe('applyPromptFilters condo + price (SE3)', () => {
    it('pins style instead of class for condos under $500k', () => {
        const out = applyPromptFilters('Condos under $500k in Boca West', {
            class: ['CondoProperty'],
            neighborhood: 'Boca West',
        });
        assert.ok(out['style']);
        assert.equal(out['class'], undefined);
        assert.equal(out['maxPrice'], 500_000);
        assert.equal(out['listingType'], 'condo');
    });
});
//# sourceMappingURL=aiAssistantClubMatch.test.js.map