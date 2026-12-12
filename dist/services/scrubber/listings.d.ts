import { RplListingsSingle } from '../../services/repliers/listings.js';
import { RplStatus } from '../../types/repliers.js';
import BaseScrubber from './base.js';
export type RequiredFields<T, K extends keyof T> = T & Required<Pick<T, K>>;
export interface ScrubberFunctionParams {
    state: {
        user?: Record<string, unknown>;
    };
}
export type ImportantFields = 'permissions' | 'status' | 'address' | 'duplicates' | 'boardId';
export declare class ListingsScrubber extends BaseScrubber {
    private args;
    constructor(args: any[] | [ScrubberFunctionParams, ...any[]]);
    private registered;
    private asGuest;
    private scrubHistoryItem;
    private asUser;
    private asAnyone;
    extend(data: Partial<RplListingsSingle>, fields: Array<ImportantFields>, source: RequiredFields<Partial<RplListingsSingle>, ImportantFields>): RequiredFields<Partial<RplListingsSingle>, ImportantFields>;
    mapLastStatus(item: {
        status?: RplStatus;
        lastStatus?: string;
    }): RplStatus;
    scrub(data: RequiredFields<Partial<RplListingsSingle>, ImportantFields>): Partial<RplListingsSingle>;
}
export declare const scrubbed: (key?: string) => (_target: any, memberName: string, propertyDescriptor: PropertyDescriptor) => {
    get(): (...args: any[] | [ScrubberFunctionParams, ...any[]]) => any;
};
//# sourceMappingURL=listings.d.ts.map