import assert from 'node:assert/strict';
import { submissionIdForLead } from './suresendSubmissionId.js';
const personId = 'person-1';
assert.equal(submissionIdForLead({ data: { id: 'event-9' } }, personId), 'event-9');
assert.equal(submissionIdForLead({ id: 'event-2' }, personId), 'event-2');
assert.equal(submissionIdForLead({ event: { id: 'event-3' } }, personId), 'event-3');
assert.equal(submissionIdForLead({ data: { id: 42 } }, personId), '42');
for (const body of [undefined, { person: { id: personId } }, { data: { id: personId } }]) {
    const submissionId = submissionIdForLead(body, personId);
    assert.notEqual(submissionId, personId);
    assert.match(submissionId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
}
console.log('suresendSubmissionId ok');
//# sourceMappingURL=suresendSubmissionId.test.js.map