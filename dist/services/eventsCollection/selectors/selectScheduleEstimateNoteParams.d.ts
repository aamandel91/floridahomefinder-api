import BaseEventCollectionSelector from './baseEventCollectionSelector.js';
import { BossNoteCreateRequest } from '../../boss.js';
import { RplEstimateSingle } from 'services/repliers/estimate.js';
export interface ScheduleEstimateNoteParams {
    estimate: RplEstimateSingle;
    date: string;
    time: string;
}
export default class SelectScheduleEstimateNoteParams {
    private baseEventCollectionSelector;
    constructor(baseEventCollectionSelector: BaseEventCollectionSelector);
    select: (params: ScheduleEstimateNoteParams) => Promise<BossNoteCreateRequest>;
}
//# sourceMappingURL=selectScheduleEstimateNoteParams.d.ts.map