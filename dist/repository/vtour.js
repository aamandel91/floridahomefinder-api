import { VTourModel } from '../models/VTour.js';
export var VtourLinkType;
(function (VtourLinkType) {
    VtourLinkType["youtube"] = "youtube";
    VtourLinkType["text"] = "text";
})(VtourLinkType || (VtourLinkType = {}));
export class VtourRepository {
    async create(params) {
        try {
            const doc = await VTourModel.create({
                vtourId: params.id,
                ownerId: String(params.owner_id),
                data: params.data,
            });
            return [this.toRow(doc.toObject())];
        }
        catch (err) {
            if (err?.code === 11000)
                return [];
            throw err;
        }
    }
    async remove(id) {
        const result = await VTourModel.deleteOne({ vtourId: id });
        return result.deletedCount ?? 0;
    }
    async update(id, params) {
        const result = await VTourModel.updateOne({ vtourId: id }, { $set: { data: params.data } });
        return result.modifiedCount ?? 0;
    }
    async getOne(id) {
        const doc = await VTourModel.findOne({ vtourId: id }).lean();
        if (!doc)
            return undefined;
        return this.toRow(doc);
    }
    toRow(doc) {
        return {
            id: doc.vtourId,
            owner_id: doc.ownerId ? Number(doc.ownerId) : undefined,
            data: doc.data,
            created_at: doc.createdAt,
            updated_at: doc.updatedAt,
        };
    }
}
//# sourceMappingURL=vtour.js.map