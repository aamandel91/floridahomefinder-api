import { NavigationItemModel } from '../models/NavigationItem.js';
function toObjectId(id) {
    return String(id);
}
export class NavigationRepository {
    async createItem(orgId, input) {
        const item = await NavigationItemModel.create({
            orgId: toObjectId(orgId),
            label: input.label,
            type: input.type,
            url: input.url || undefined,
            icon: input.icon || undefined,
            position: input.position,
            dropdownItems: input.dropdown_items || [],
            target: input.target || '_self',
            cssClasses: input.css_classes || undefined,
            visible: input.visible !== undefined ? input.visible : true,
            orderIndex: input.order_index || 0,
        });
        return this.formatItem(item.toObject());
    }
    async updateItem(orgId, id, input) {
        const updateData = {};
        if (input.label !== undefined)
            updateData.label = input.label;
        if (input.type !== undefined)
            updateData.type = input.type;
        if (input.url !== undefined)
            updateData.url = input.url;
        if (input.icon !== undefined)
            updateData.icon = input.icon;
        if (input.position !== undefined)
            updateData.position = input.position;
        if (input.dropdown_items !== undefined)
            updateData.dropdownItems = input.dropdown_items;
        if (input.target !== undefined)
            updateData.target = input.target;
        if (input.css_classes !== undefined)
            updateData.cssClasses = input.css_classes;
        if (input.visible !== undefined)
            updateData.visible = input.visible;
        if (input.order_index !== undefined)
            updateData.orderIndex = input.order_index;
        const item = await NavigationItemModel.findOneAndUpdate({ _id: toObjectId(id), orgId: toObjectId(orgId) }, updateData, { new: true }).lean();
        return this.formatItem(item);
    }
    async getItemById(orgId, id) {
        const item = await NavigationItemModel.findOne({
            _id: toObjectId(id),
            orgId: toObjectId(orgId),
        }).lean();
        return item ? this.formatItem(item) : null;
    }
    async getItems(orgId, filters = {}) {
        const query = { orgId: toObjectId(orgId) };
        if (filters.position) {
            query.position = filters.position;
        }
        if (filters.visible !== undefined) {
            query.visible = filters.visible;
        }
        const items = await NavigationItemModel.find(query)
            .sort({ orderIndex: 1 })
            .lean();
        return items.map((item) => this.formatItem(item));
    }
    async deleteItem(orgId, id) {
        const result = await NavigationItemModel.deleteOne({
            _id: toObjectId(id),
            orgId: toObjectId(orgId),
        });
        return result.deletedCount > 0;
    }
    async reorderItems(orgId, itemIds) {
        await Promise.all(itemIds.map((itemId, index) => NavigationItemModel.updateOne({ _id: toObjectId(itemId), orgId: toObjectId(orgId) }, { orderIndex: index })));
    }
    formatItem(item) {
        const id = item._id ?? item.id;
        return {
            id: BigInt(String(id)),
            org_id: BigInt(String(item.orgId)),
            label: item.label,
            type: item.type,
            url: item.url ?? null,
            icon: item.icon ?? null,
            position: item.position,
            dropdown_items: item.dropdownItems ?? [],
            target: item.target,
            css_classes: item.cssClasses ?? null,
            visible: item.visible,
            order_index: item.orderIndex,
            created_at: new Date(item.createdAt),
            updated_at: new Date(item.updatedAt),
        };
    }
}
//# sourceMappingURL=navigation.js.map