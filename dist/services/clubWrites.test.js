import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { snapshotToUpdateInput } from './clubWrites.js';
describe('snapshotToUpdateInput', () => {
    it('omits identity fields and keeps content', () => {
        const patch = snapshotToUpdateInput({
            _id: 'abc',
            slug: 'keep-slug',
            createdAt: new Date(),
            updatedAt: new Date(),
            name: 'Ibis',
            aiSummary: 'Golf community',
            areaId: '507f1f77bcf86cd799439011',
            feesVerifiedOn: '2025-03-15',
        });
        assert.equal(patch.name, 'Ibis');
        assert.equal(patch.aiSummary, 'Golf community');
        assert.equal(patch.areaId, '507f1f77bcf86cd799439011');
        assert.equal(patch.feesVerifiedOn, '2025-03-15');
        assert.equal(patch.slug, undefined);
    });
});
//# sourceMappingURL=clubWrites.test.js.map