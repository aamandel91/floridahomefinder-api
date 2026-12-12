import BossService, { BossEventsCreateRequest, BossNoteCreateRequest } from '../boss.js';
import type { AppConfig } from '../../config.js';
type Context = any;
import UserService from '../../services/user.js';
export type EventsCollectionPropertiesSelector = (ctx: Context) => Promise<BossEventsCreateRequest | null>;
export type NotesCollectionPropertiesSelector = (ctx: Context) => Promise<BossNoteCreateRequest | null>;
export default class EventsCollectionService {
    private boss;
    private userService;
    private config;
    constructor(boss: BossService, userService: UserService, config: AppConfig);
    eventsCreate(params: Partial<BossEventsCreateRequest>): void;
    noteCreate(params: BossNoteCreateRequest): Promise<void>;
    private getPersonId;
    assignAgent(person: BossEventsCreateRequest['person']): {
        assignedUserId: number;
        assignedTo?: undefined;
    } | {
        assignedTo: string;
        assignedUserId?: undefined;
    };
    assignTags(person: BossEventsCreateRequest['person']): string[];
}
export {};
//# sourceMappingURL=eventsCollection.d.ts.map