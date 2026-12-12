import joi from 'joi';
import { RplClass } from '../types/repliers.js';
/** Resolve a county slug (e.g. "broward-county") to the Repliers area name (e.g. "Broward"). */
export declare function countySlugToName(slug: string): string | undefined;
export declare const statsWidgetsSchema: joi.ObjectSchema<StatsWidgetsDto>;
export interface StatsWidgetsDto {
    map: [number, number][][];
    class: RplClass[];
    area: string[];
    city: string[];
    neighborhood: string[];
    district: string[];
    community: string;
    historyMonthsCount: number;
}
export declare const statsNeighborhoodsrankingSchema: joi.ObjectSchema<StatsNeighborhoodsrankingDto>;
export interface StatsNeighborhoodsrankingDto {
    class: RplClass[];
    limit: number;
    sorting: 'gainLowToHigh' | 'gainHighToLow' | 'avgHighToLow' | 'avgLowToHigh';
}
export declare const statsCommunitiesSchema: joi.ObjectSchema<StatsCommunitiesDto>;
export interface StatsCommunitiesDto {
    districtId?: number;
}
export declare const statsCountySchema: joi.ObjectSchema<StatsCountyDto>;
export interface StatsCountyDto {
    countySlug: string;
    class?: string[];
    style?: string[];
    minPrice?: number;
    neighborhood?: string[];
}
export declare const statsCitySchema: joi.ObjectSchema<StatsCityDto>;
export interface StatsCityDto {
    citySlug: string;
    class?: string[];
    style?: string[];
    minPrice?: number;
    neighborhood?: string[];
}
//# sourceMappingURL=stats.d.ts.map