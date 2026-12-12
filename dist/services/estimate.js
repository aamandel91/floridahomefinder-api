import { howSimilar } from '../lib/utils.js';
import { rplListingClassToRplClassMapper } from './repliers/listings.js';
import { RplSortBy, RplStatus, RplYesNo } from '../types/repliers.js';
import _debug from 'debug';
import { ApiError } from '../lib/errors.js';
import { UserRole } from '../constants.js';
import dayjs from 'dayjs';
const debug = _debug('repliers:services:estimate');
export function estimateBounds(estimate, confidence) {
    return {
        estimateLow: estimate - estimate * confidence,
        estimateHigh: estimate + estimate * confidence
    };
}
export function ownerAdjustedEstimates(estimate, confidence, data) {
    if (data && data.improvements) {
        const { maintenanceSpent = 0, improvementSpent = 0, landscapingSpent = 0 } = data.improvements;
        const adjustedEstimate = estimate +
            maintenanceSpent * 0.6 +
            improvementSpent * 0.8 +
            landscapingSpent * 0.7;
        return {
            estimate: adjustedEstimate,
            ...estimateBounds(adjustedEstimate, confidence)
        };
    }
    return {
        estimate,
        ...estimateBounds(estimate, confidence)
    };
}
const isUser = (params) => !!('clientId' in params && params.clientId);
export default class EstimateService {
    config;
    listings;
    historicalListings;
    estimate;
    usersService;
    propertyDetailsFields = [
        'class',
        'address',
        'images[0]',
        'listDate',
        'updatedOn',
        'details.propertyType',
        'details.exteriorConstruction1',
        'details.exteriorConstruction2',
        'details.numBedrooms',
        'details.numBathrooms',
        'details.numGarageSpaces',
        'details.numParkingSpaces',
        'details.sqft',
        'details.yearBuilt',
        'details.swimmingPool',
        'details.numFireplaces',
        'details.heating',
        'details.style',
        'details.basement1',
        'details.basement2',
        'details.den',
        'details.patio',
        'lot.depth',
        'lot.width',
        'lot.measurement',
        'lot.acres',
        'lot.squareFeet',
        'lot.features',
        'taxes.annualAmount',
        'condominium.fees.maintenance',
        'condominium.pets',
        'condominium.exposure',
        'condominium.ammenities'
    ];
    historicalServiceEnabled = false;
    constructor(config, listings, historicalListings, estimate, usersService) {
        this.config = config;
        this.listings = listings;
        this.historicalListings = historicalListings;
        this.estimate = estimate;
        this.usersService = usersService;
        if (this.config.repliers.historical_data_key) {
            this.historicalListings.switchKey(this.config.repliers.historical_data_key);
            this.historicalServiceEnabled = true;
        }
    }
    async propertyDetails(params) {
        debug('[propertyDetails] params %O', params);
        const foundListing = await this.findListingByAddress(params);
        if (!foundListing) {
            return this.handleEmptyResponse(params);
        }
        const listing = this.shouldAdjustTax(foundListing)
            ? await this.adjustPropertyTax(foundListing)
            : foundListing;
        const { mostSimilar = undefined, similarity = 0 } = isUser(params)
            ? await this.findSimilarClientEstimate(params)
            : {};
        if (similarity < 0.9) {
            return listing;
        }
        return {
            ...listing,
            data: mostSimilar?.payload?.data,
            similarity
        };
    }
    async findListingByAddress(params) {
        const searchParams = {
            listings: true,
            status: [RplStatus.U, RplStatus.A],
            city: [params.city],
            streetName: params.streetName,
            streetNumber: params.streetNumber,
            streetSuffix: params.streetSuffix,
            streetDirection: params.streetDirection,
            zip: params.zip,
            unitNumber: params.unitNumber,
            displayInternetEntireListing: RplYesNo.Y,
            sortBy: RplSortBy.createdOnDesc,
            resultsPerPage: 1,
            fields: this.propertyDetailsFields.join(',')
        };
        debug('[propertyDetails] searchParams %O', searchParams);
        const response = await this.listings.search(searchParams);
        debug('[propertyDetails] response.listings %O', response.listings);
        if (response?.listings?.at(0)) {
            return response.listings.at(0);
        }
        return this.historicalServiceEnabled
            ? this.fetchFromHistory(searchParams)
            : undefined;
    }
    async fetchFromHistory(searchParams) {
        const historicalResponse = await this.historicalListings.search(searchParams);
        debug('[propertyDetails] historicalResponse.listings %O', historicalResponse.listings);
        return historicalResponse?.listings?.at(0);
    }
    async handleEmptyResponse(params) {
        if (this.config.settings.extended_property_details) {
            const address = await this.getAddressData(params);
            const taxes = await this.getAverageTax({
                neighborhood: address?.neighborhood,
                city: params.city
            });
            return taxes
                ? {
                    address,
                    taxes
                }
                : {
                    address
                };
        }
        return undefined;
    }
    shouldAdjustTax(listing) {
        const listingTaxYear = this.getListingTaxYear(listing);
        return (listingTaxYear !== new Date().getFullYear() ||
            listingTaxYear !== this.getCurrentTaxYear());
    }
    getCurrentTaxYear() {
        const today = new Date();
        return today.getMonth() < 6 ? today.getFullYear() - 1 : today.getFullYear(); // we want to use prev year stats if we are before June
    }
    getListingTaxYear(listing) {
        const assessmentYear = listing.taxes.assessmentYear || listing.listDate || listing.updatedOn;
        return new Date(assessmentYear).getFullYear();
    }
    async adjustPropertyTax(listing) {
        const currentTaxYear = this.getCurrentTaxYear();
        const listingTaxYear = this.getListingTaxYear(listing);
        const MINIMUM_REQUIRED_RECORDS = 15;
        const { address } = listing;
        const statKey = 'avg';
        const searchParams = {
            status: [RplStatus.U, RplStatus.A],
            city: [address['city']],
            statistics: `${statKey}-tax,grp-yr`,
            listings: false,
            class: [rplListingClassToRplClassMapper[listing.class]],
            propertyType: listing.propertyType
        };
        try {
            debug('[propertyDetails] adjustPropertyTax fetching tax stats %O', searchParams);
            const response = await (this.historicalServiceEnabled
                ? this.historicalListings.search(searchParams)
                : this.listings.search(searchParams));
            debug('[propertyDetails] adjustPropertyTax fetched tax stats %O', response);
            const { statistics } = response;
            const listingYearStats = statistics.tax.yr?.[`${listingTaxYear}`];
            const currentYearStats = statistics.tax.yr?.[`${currentTaxYear}`];
            const noListingYearStats = !listingYearStats ||
                listingYearStats.count < MINIMUM_REQUIRED_RECORDS ||
                !listingYearStats[statKey];
            const noCurrentYearStats = !currentYearStats ||
                currentYearStats.count < MINIMUM_REQUIRED_RECORDS ||
                !currentYearStats[statKey];
            // if no tax for current listing, use current year med
            if (!listing.taxes.annualAmount) {
                listing.taxes.annualAmount = currentYearStats?.[statKey] || 0;
                return listing;
            }
            // not enough stats to determine multiplier, so use tax as is
            if (noCurrentYearStats || noListingYearStats) {
                return listing;
            }
            const taxMultiplier = this.getTaxMultiplier(listingYearStats[statKey], currentYearStats[statKey]);
            listing.taxes.annualAmount = Math.round(listing.taxes.annualAmount * taxMultiplier);
            return listing;
        }
        catch (err) {
            debug('[propertyDetails] adjustPropertyTax error %O', err);
            return listing;
        }
    }
    getTaxMultiplier(originalYearTax, targetYearTax) {
        return targetYearTax / originalYearTax;
    }
    async getAddressData(params) {
        const minStreetNumber = +params.streetNumber - 50;
        const maxStreetNumber = +params.streetNumber + 50;
        const searchParams = {
            listings: true,
            status: [RplStatus.U, RplStatus.A],
            city: [params.city],
            streetName: params.streetName,
            maxStreetNumber: maxStreetNumber.toString(),
            minStreetNumber: minStreetNumber > 1 ? minStreetNumber.toString() : '1',
            sortBy: RplSortBy.createdOnDesc,
            resultsPerPage: 999,
            fields: 'address'
        };
        const result = {
            city: params.city
        };
        try {
            debug('[propertyDetails] getAddressData %O', searchParams);
            const response = await this.historicalListings.search(searchParams);
            debug('[propertyDetails] address.data %O', response);
            const listings = response['listings'];
            if (listings.length === 0) {
                return result;
            }
            const closest = this.findClosestLocation(params, listings);
            if (closest && closest.address['neighborhood']) {
                result['neighborhood'] = String(closest.address['neighborhood']);
            }
        }
        catch (err) {
            debug('[propertyDetails] getAddressData error %O', err);
        }
        finally {
            return result;
        }
    }
    findClosestLocation(params, listings) {
        let closest = null;
        let closestSameParity = null;
        let closestDistanceSameParity = Infinity;
        let closestDistance = Infinity;
        const targetStreetNumber = +params.streetNumber;
        const minimumSatisfactoryDistance = 5; // if we found listing withing this distance same parity, we are happy
        debug('[propertyDetails] findClosestLocation in %O listings', listings.length);
        for (const listing of listings) {
            if (!listing.address['streetNumber'] ||
                isNaN(+listing.address['streetNumber'])) {
                continue;
            }
            const listingStreetNumber = +listing.address['streetNumber'];
            const distance = Math.abs(targetStreetNumber - listingStreetNumber);
            const isSameParity = targetStreetNumber % 2 === listingStreetNumber % 2;
            if (isSameParity && distance <= minimumSatisfactoryDistance) {
                debug('[propertyDetails] findClosestLocation found minimumSatisfactoryDistance %0', listing);
                return listing;
            }
            if (isSameParity && distance < closestDistanceSameParity) {
                closestSameParity = listing;
                closestDistanceSameParity = distance;
            }
            else if (distance < closestDistance) {
                closest = listing;
                closestDistance = distance;
            }
        }
        if (closestSameParity) {
            debug('[propertyDetails] findClosestLocation found same parity %0', closestSameParity);
            return closestSameParity;
        }
        else {
            debug('[propertyDetails] findClosestLocation found %0', closest);
            return closest;
        }
    }
    async getAverageTax({ city, neighborhood }) {
        const search = {
            city: [city],
            neighborhood: neighborhood ? [neighborhood] : [],
            status: [RplStatus.U, RplStatus.A],
            listings: false,
            minListDate: dayjs()
                .subtract(12, 'months')
                .format('YYYY-MM-DD'),
            statistics: 'med-tax'
        };
        try {
            debug('[getAverageTax] search %O', search);
            const response = await this.listings.search(search);
            const { statistics } = response;
            return {
                annualAmount: statistics.tax.med,
                assessmentYear: this.getCurrentTaxYear()
            };
        }
        catch (err) {
            debug('[getAverageTax] error %O', err);
            return undefined;
        }
    }
    async findSimilarClientEstimate(params) {
        const { estimates: prevEstimates } = await this.estimate.get({
            clientId: params.clientId
        });
        const simParams = {
            city: params.city,
            streetName: params.streetName,
            streetNumber: params.streetNumber,
            unitNumber: params.unitNumber,
            zip: params.zip
        };
        const mostSimilar = prevEstimates
            .sort((a, b) => {
            return howSimilar(simParams, a.payload.address) >
                howSimilar(simParams, b.payload.address)
                ? -1
                : 1;
        })
            .at(0);
        const similarity = mostSimilar
            ? howSimilar(simParams, mostSimilar.payload.address)
            : undefined;
        return {
            mostSimilar,
            similarity
        };
    }
    async add(params) {
        debug('[add] params %O', params);
        const { data, ...otherParams } = params;
        const repliersParams = {
            ...otherParams,
            ...(isUser(params)
                ? {
                    data,
                    sendEmailNow: (params.sendEmailNow ||
                        this.config.repliers.estimatesNotificationSettings
                            ?.sendEmailNow) ??
                        false,
                    sendEmailMonthly: (params.sendEmailMonthly ||
                        this.config.repliers.estimatesNotificationSettings
                            ?.sendEmailMonthly) ??
                        false
                }
                : {
                    data: undefined
                })
        };
        let result = await this.estimate.add(repliersParams);
        if (params?.data) {
            result = {
                ...this.adjustEstimates(result, params.data),
                ...(!isUser(params)
                    ? {
                        request: {
                            ...result.request,
                            data: params?.data
                        }
                    }
                    : {})
            };
        }
        return result;
    }
    async get(params) {
        debug('[get] params %O', params);
        const { clientId: _clientId, ...requestParams } = params;
        const { estimates } = await this.estimate.get(requestParams);
        if (estimates.length <= 0) {
            throw new ApiError('Not found', 404);
        }
        let result = estimates.at(0);
        if ('data' in result.payload) {
            result = this.adjustEstimates(result, result.payload.data);
        }
        return result;
    }
    adjustHistory(result /*RplEstimateSingle | RplEstimateAddResponse*/, delta) {
        if (delta > 0 && result.history && 'mth' in result.history) {
            for (const [, estimate] of Object.entries(result.history.mth)) {
                estimate.value += delta;
            }
        }
    }
    adjustEstimates(result, data) {
        const unadjustedEstimate = result.estimate;
        const adjustedEstimates = ownerAdjustedEstimates(result.estimate, result.confidence, data);
        result = {
            ...result,
            ...adjustedEstimates
        };
        const delta = adjustedEstimates.estimate - unadjustedEstimate;
        this.adjustHistory(result, delta);
        return result;
    }
    async patch(params) {
        return this.estimate.patch({
            ...params
        });
    }
    async getByClientId(params) {
        debug('[get] params %O', params);
        const { clientId } = params;
        const { estimates } = await this.estimate.get({
            clientId
        });
        return estimates.map((result) => {
            if ('data' in result.payload) {
                result = this.adjustEstimates(result, result.payload.data);
            }
            return result;
        });
    }
    async delete(params) {
        debug('[delete] params %O', params);
        return await this.estimate.delete({
            estimateId: params.estimateId
        });
    }
    async checkOwnership(params) {
        debug('[checkOwnership] params %O', params);
        const { estimateId, userId, userRole } = params;
        const estimate = params.estimate ??
            (await this.get({
                estimateId: estimateId
            }));
        if (!estimate) {
            return false;
        }
        if (userRole === UserRole.Agent) {
            const client = await this.usersService.info(estimate.clientId);
            return String(userId) === String(client.agentId);
        }
        else if (userRole === UserRole.User) {
            return String(userId) === String(estimate.clientId);
        }
        return false;
    }
}
//# sourceMappingURL=estimate.js.map