import assert from 'node:assert/strict';
import { signEngagementToken, verifyEngagementToken, } from './emailEngagementToken.js';
const EMAIL = 'lead@example.com';
// ─── Roundtrip ─────────────────────────────────────────────────
const click = signEngagementToken({
    email: EMAIL,
    purpose: 'click',
    mlsNumber: 'FLS123456',
    campaign: 'digest:abc123',
});
const clickPayload = verifyEngagementToken(click, 'click');
assert.ok(clickPayload, 'click token verifies');
assert.equal(clickPayload.email, EMAIL);
assert.equal(clickPayload.mlsNumber, 'FLS123456');
assert.equal(clickPayload.campaign, 'digest:abc123');
assert.ok(clickPayload.exp > Date.now() / 1000);
// Email is normalized (trim + lowercase)
const noisy = signEngagementToken({ email: '  Lead@Example.COM ', purpose: 'open' });
assert.equal(verifyEngagementToken(noisy, 'open').email, EMAIL);
// ─── Purpose binding: a pixel token can never verify as a click ─
const open = signEngagementToken({ email: EMAIL, purpose: 'open' });
assert.equal(verifyEngagementToken(open, 'click'), null);
assert.equal(verifyEngagementToken(click, 'open'), null);
// ─── Tampering is rejected ─────────────────────────────────────
const [v, b64, sig] = click.split('.');
const tamperedPayload = Buffer.from(JSON.stringify({ email: 'attacker@evil.com', exp: clickPayload.exp })).toString('base64url');
assert.equal(verifyEngagementToken(`${v}.${tamperedPayload}.${sig}`, 'click'), null);
assert.equal(verifyEngagementToken(`${v}.${b64}.${sig.slice(0, -4)}AAAA`, 'click'), null);
assert.equal(verifyEngagementToken('v1.garbage.garbage', 'click'), null);
assert.equal(verifyEngagementToken('not-a-token', 'click'), null);
// ─── Expiry ────────────────────────────────────────────────────
const expired = signEngagementToken({
    email: EMAIL,
    purpose: 'click',
    ttlDays: -1,
});
assert.equal(verifyEngagementToken(expired, 'click'), null);
console.log('emailEngagementToken.test.ts: all assertions passed');
//# sourceMappingURL=emailEngagementToken.test.js.map