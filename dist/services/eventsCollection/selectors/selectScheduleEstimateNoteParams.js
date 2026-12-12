import _debug from 'debug';
const debug = _debug('repliers:services:SelectScheduleEstimateNoteParams');
export default class SelectScheduleEstimateNoteParams {
    baseEventCollectionSelector;
    constructor(baseEventCollectionSelector) {
        this.baseEventCollectionSelector = baseEventCollectionSelector;
    }
    select = async (params) => {
        debug('[SelectEstimateNoteParams] estimateParams %O', params);
        const { estimate, date, time } = params;
        const addressShort = estimate.payload?.address
            ? this.baseEventCollectionSelector.addressShort(estimate.payload.address)
            : 'unknown address';
        const price = this.baseEventCollectionSelector.formatPrice(estimate?.estimate);
        const estimateUrl = this.baseEventCollectionSelector.getEstimateUrl(estimate);
        const city = estimate.payload?.address?.city || 'unknown city';
        return {
            subject: `Client requested to schedule a meeting regarding estimate`,
            body: `<p>User requested a meeting to be held on <b>${date} at ${time}.</b>. <br /><b>${price}</b> property at <b>${addressShort}, ${city}</b>. Click <a href="${estimateUrl}" target="__blank">here</a> to view estimate details.</p>`,
            isHtml: true
        };
    };
}
//# sourceMappingURL=selectScheduleEstimateNoteParams.js.map