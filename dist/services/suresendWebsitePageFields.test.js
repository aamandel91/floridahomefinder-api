import test from 'node:test';
import assert from 'node:assert/strict';
import { applyWebsitePageFieldPolicy, LANDING_PAGE_FIELD, LANDING_REFERRER_FIELD, WEBSITE_REGISTRATION_PAGE_FIELD, } from './suresendWebsitePageFields.js';
test('keeps first-touch landing and registration URLs', () => {
    const result = applyWebsitePageFieldPolicy({
        [LANDING_PAGE_FIELD]: 'https://site.com/a',
        [LANDING_REFERRER_FIELD]: 'https://chatgpt.com/',
        [WEBSITE_REGISTRATION_PAGE_FIELD]: 'https://site.com/reg',
        site: 'FloridaHomeFinder',
    }, {
        existing: {
            [LANDING_PAGE_FIELD]: 'https://site.com/first',
            [LANDING_REFERRER_FIELD]: 'https://google.com/',
            utm_source: 'chatgpt',
            [WEBSITE_REGISTRATION_PAGE_FIELD]: 'https://site.com/step1',
        },
        source: 'registration_step2',
    });
    assert.equal(result.customFields[LANDING_PAGE_FIELD], undefined);
    assert.equal(result.customFields[LANDING_REFERRER_FIELD], undefined);
    assert.equal(result.customFields.utm_source, undefined);
    assert.equal(result.customFields[WEBSITE_REGISTRATION_PAGE_FIELD], undefined);
    assert.equal(result.customFields.site, 'FloridaHomeFinder');
});
test('sets landing and registration on new contacts', () => {
    const result = applyWebsitePageFieldPolicy({
        [LANDING_PAGE_FIELD]: 'https://site.com/land',
        [WEBSITE_REGISTRATION_PAGE_FIELD]: 'https://site.com/reg',
    }, { source: 'registration_step1' });
    assert.equal(result.customFields[LANDING_PAGE_FIELD], 'https://site.com/land');
    assert.equal(result.customFields[WEBSITE_REGISTRATION_PAGE_FIELD], 'https://site.com/reg');
});
test('preserves first-touch click IDs on existing contacts', () => {
    const result = applyWebsitePageFieldPolicy({
        gclid: 'NEW_GCLID',
        gbraid: 'NEW_GBRAID',
        utm_content: 'new-ad',
    }, {
        existing: {
            gclid: 'FIRST_GCLID',
            utm_campaign: 'spring',
        },
    });
    assert.equal(result.customFields.gclid, undefined);
    assert.equal(result.customFields.gbraid, 'NEW_GBRAID');
    assert.equal(result.customFields.utm_content, 'new-ad');
});
test('drops registration field on non-registration forms and surfaces submit page', () => {
    const result = applyWebsitePageFieldPolicy({
        [WEBSITE_REGISTRATION_PAGE_FIELD]: 'https://site.com/tour',
    }, { source: 'property_detail_page' });
    assert.equal(result.customFields[WEBSITE_REGISTRATION_PAGE_FIELD], undefined);
    assert.equal(result.formSubmitPage, 'https://site.com/tour');
});
//# sourceMappingURL=suresendWebsitePageFields.test.js.map