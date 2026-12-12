import RepliersListings, { RplListingsSingle } from './repliers/listings.js';
import { DeleteEstimateDto, EstimateGetDto, EstimatePropertyDetailsDto, EstimatesByClientIdGetDto, RplEstimatePatchDto } from '../validate/estimate.js';
import RepliersEstimate, { RplEstimateAddDto, RplEstimateAddData, RplEstimateAddResponse, RplEstimateSingle } from './repliers/estimate.js';
import type { AppConfig } from '../config.js';
import { UserRole } from '../constants.js';
import UserService from './user.js';
type EstimateBounds = {
    estimateLow: number;
    estimateHigh: number;
};
type BoundedEstimate = {
    estimate: number;
} & EstimateBounds;
type PropertyDetailsListingResponse = Partial<RplListingsSingle & RplEstimateAddDto['data'] & {
    similarity: number | undefined;
}>;
type PropertyDetailsEmptyResponse = undefined;
type CheckOwnershipParams = {
    userRole: UserRole;
    userId: number;
} & ({
    estimateId: number;
    estimate?: RplEstimateSingle | undefined;
} | {
    estimateId?: number | undefined;
    estimate: RplEstimateSingle;
});
export declare function estimateBounds(estimate: number, confidence: number): EstimateBounds;
export declare function ownerAdjustedEstimates(estimate: number, confidence: number, data: RplEstimateAddData | undefined): BoundedEstimate;
export default class EstimateService {
    private config;
    private listings;
    private historicalListings;
    private estimate;
    private usersService;
    private propertyDetailsFields;
    private historicalServiceEnabled;
    constructor(config: AppConfig, listings: RepliersListings, historicalListings: RepliersListings, estimate: RepliersEstimate, usersService: UserService);
    propertyDetails(params: EstimatePropertyDetailsDto): Promise<PropertyDetailsListingResponse | PropertyDetailsEmptyResponse>;
    private findListingByAddress;
    private fetchFromHistory;
    private handleEmptyResponse;
    private shouldAdjustTax;
    private getCurrentTaxYear;
    private getListingTaxYear;
    private adjustPropertyTax;
    private getTaxMultiplier;
    private getAddressData;
    private findClosestLocation;
    private getAverageTax;
    private findSimilarClientEstimate;
    add(params: RplEstimateAddDto): Promise<RplEstimateSingle | RplEstimateAddResponse>;
    get(params: EstimateGetDto): Promise<RplEstimateSingle>;
    private adjustHistory;
    private adjustEstimates;
    patch(params: RplEstimatePatchDto): Promise<import("./repliers/estimate.js").RplEstimateGetResponse>;
    getByClientId(params: EstimatesByClientIdGetDto): Promise<RplEstimateSingle[]>;
    delete(params: DeleteEstimateDto): Promise<import("./repliers/estimate.js").RplEstimateGetResponse>;
    checkOwnership(params: CheckOwnershipParams): Promise<boolean>;
}
export {};
//# sourceMappingURL=estimate.d.ts.map