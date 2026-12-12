import RepliersBase from './base.js';
import _debug from 'debug';
const debug = _debug('repliers:services:repliers:normalize');
export default class RepliersNormalize extends RepliersBase {
    async normalizeRETS(listings) {
        return this.request('POST', `/property/normalize`, undefined, {
            listings
        });
    }
    mapNormalizedData(data, listing) {
        debug('[mapNormalizedData] listing: %O', listing);
        debug('[mapNormalizedData] normalized data: %O', data);
        const details = {
            ...listing.details,
            basement1: data.Basement ? data.Basement.join(',') : null,
            basement2: null,
            exteriorConstruction1: data.ConstructionMaterials
                ? data.ConstructionMaterials.join(',')
                : null,
            exteriorConstruction2: null,
            heating: data.Heating ? data.Heating.join(',') : null,
            swimmingPool: data.PoolFeatures ? data.PoolFeatures.join(',') : null,
            numBathrooms: data.BathroomsFull,
            numBedrooms: data.BedroomsTotal,
            numGarageSpaces: data.GarageSpaces,
            numParkingSpaces: data.ParkingTotal,
            propertyType: data.PropertyType,
            style: data.PropertySubType,
            sqft: data.AboveGradeFinishedArea
        };
        const lot = {
            ...listing.lot,
            measurement: data.LotSizeUnits,
            width: data.FrontageLength,
            depth: data.LotDepth
        };
        const condominium = listing.condominium
            ? {
                ...listing.condominium,
                pets: data.PetsAllowed,
                fees: {
                    ...listing.condominium.fees,
                    maintenance: data.AssociationFee
                }
            }
            : undefined;
        const mappedData = {
            ...listing,
            lot,
            details,
            condominium
        };
        debug('[mapNormalizedData] mappedData: %O', mappedData);
        return mappedData;
    }
}
//# sourceMappingURL=normalize.js.map