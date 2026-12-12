import RepliersBase, { ApiResponse } from './base.js';
import { RplListingsSingle } from './listings.js';
export type RplListingsSingleRETS = RplListingsSingle;
export interface NormalizedData {
    LotSizeUnits: string;
    FrontageLength: string;
    LotDepth: string;
    TaxAnnualAmount: number;
    AssociationFee: number;
    PetsAllowed: string;
    PropertySubType: string;
    BathroomsFull: number;
    PropertyType: string;
    GarageSpaces: number;
    ParkingTotal: number;
    BedroomsTotal: number;
    PoolFeatures: string[];
    ConstructionMaterials: string[];
    Basement: string[];
    Heating: string[];
    YearBuilt: string;
    AboveGradeFinishedArea: number;
}
export interface NormalizeResponse extends ApiResponse {
    value: NormalizedData[];
}
export default class RepliersNormalize extends RepliersBase {
    normalizeRETS(listings: RplListingsSingleRETS[]): Promise<NormalizeResponse>;
    mapNormalizedData(data: NormalizedData, listing: RplListingsSingleRETS): RplListingsSingle;
}
//# sourceMappingURL=normalize.d.ts.map