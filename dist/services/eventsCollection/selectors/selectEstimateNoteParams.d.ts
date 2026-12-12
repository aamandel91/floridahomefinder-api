import BaseEventCollectionSelector from './baseEventCollectionSelector.js';
import { RplEstimateAddResponse, RplEstimateSingle } from '../../repliers/estimate.js';
import { NotesCollectionPropertiesSelector } from '../eventsCollection.js';
export interface EstimateNoteParams {
    estimate: RplEstimateSingle | RplEstimateAddResponse;
}
export default class SelectEstimateNoteParams {
    private baseEventCollectionSelector;
    constructor(baseEventCollectionSelector: BaseEventCollectionSelector);
    select: NotesCollectionPropertiesSelector;
    private getEstimatedPropertyNoteOptions;
    private getEstimateDetails;
    private isRplEstimateSingle;
    private isRplEstimateAddResponse;
}
//# sourceMappingURL=selectEstimateNoteParams.d.ts.map