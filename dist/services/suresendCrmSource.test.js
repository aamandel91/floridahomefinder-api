import test from 'node:test';
import assert from 'node:assert/strict';
import { tenant } from '../config/tenant.config.js';
import { firstTouchUtmSourceFromLead, isChatGptUtmSource, isLeadPpcTraffic, preserveExistingCrmSourceForChatGptVisit, resolveSureSendPersonSource, SURESEND_SOURCE_CHATGPT, } from './suresendCrmSource.js';
test('detects ChatGPT UTM sources', () => {
    for (const s of ['chatgpt', 'ChatGPT', 'openai', 'chatgpt.com', 'https://chatgpt.com/']) {
        assert.equal(isChatGptUtmSource(s), true);
    }
    assert.equal(isChatGptUtmSource('google'), false);
    assert.equal(isChatGptUtmSource('Zillow'), false);
});
test('reads first-touch utm from lead payload', () => {
    assert.equal(firstTouchUtmSourceFromLead({ utm: { source: 'chatgpt' } }), 'chatgpt');
    assert.equal(firstTouchUtmSourceFromLead({
        customFields: { utm_source: 'openai' },
    }), 'openai');
});
test('maps person source to branded Organic vs Google Ads', () => {
    const domain = tenant.brand.domain;
    assert.equal(resolveSureSendPersonSource({ trafficType: 'organic' }), `${domain} - Organic`);
    assert.equal(resolveSureSendPersonSource({ gclid: 'abc' }), `${domain} - Google Ads`);
    assert.equal(resolveSureSendPersonSource({ utm: { medium: 'cpc' } }), `${domain} - Google Ads`);
    assert.equal(isLeadPpcTraffic({ trafficType: 'ppc' }), true);
    assert.equal(isLeadPpcTraffic({ trafficType: 'direct' }), false);
});
test('preserves non-website CRM sources on ChatGPT return visits', () => {
    assert.equal(preserveExistingCrmSourceForChatGptVisit('Zillow'), true);
    assert.equal(preserveExistingCrmSourceForChatGptVisit(SURESEND_SOURCE_CHATGPT), true);
    assert.equal(preserveExistingCrmSourceForChatGptVisit('website'), false);
    assert.equal(preserveExistingCrmSourceForChatGptVisit(undefined), false);
});
//# sourceMappingURL=suresendCrmSource.test.js.map