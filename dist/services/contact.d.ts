import RepliersService from './repliers.js';
import type { AppConfig } from '../config.js';
import { ContactContactUsDto, ContactEstimateScheduleDto, ContactRequestInfoDto, ContactScheduleDto } from '../validate/contact.js';
import SelectScheduleEstimateNoteParams from './eventsCollection/selectors/selectScheduleEstimateNoteParams.js';
import EventsCollectionService from './eventsCollection/eventsCollection.js';
import BaseEventCollectionSelector from './eventsCollection/selectors/baseEventCollectionSelector.js';
import SmtpService from './smtp.js';
export default class ContactService {
    private config;
    private repliers;
    private selectScheduleEstimateNoteParams;
    private eventsCollectionService;
    private baseEstimateSelector;
    private smtp;
    constructor(config: AppConfig, repliers: RepliersService, selectScheduleEstimateNoteParams: SelectScheduleEstimateNoteParams, eventsCollectionService: EventsCollectionService, baseEstimateSelector: BaseEventCollectionSelector, smtp: SmtpService);
    contactUs(params: ContactContactUsDto): Promise<unknown>;
    schedule(params: ContactScheduleDto): Promise<unknown>;
    scheduleEstimate(params: ContactEstimateScheduleDto): Promise<void>;
    requestInfo(params: ContactRequestInfoDto): Promise<unknown>;
    private defaultMessageFields;
    private sendEmail;
}
//# sourceMappingURL=contact.d.ts.map