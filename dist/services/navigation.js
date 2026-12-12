import { ApiError } from '../lib/errors.js';
export class NavigationService {
    navRepo;
    constructor(navRepo) {
        this.navRepo = navRepo;
    }
    /**
     * Create a new navigation item
     */
    async createItem(orgId, input) {
        // Validate label
        if (!input.label) {
            throw new ApiError('Label is required', { status: 400 });
        }
        // Validate type
        const validTypes = ['internal', 'external', 'dropdown', 'mega_menu'];
        if (input.type && !validTypes.includes(input.type)) {
            throw new ApiError('Invalid navigation type', { status: 400 });
        }
        // Validate position
        const validPositions = ['left', 'right', 'mobile', 'footer'];
        if (input.position && !validPositions.includes(input.position)) {
            throw new ApiError('Invalid navigation position', { status: 400 });
        }
        // For non-dropdown types, URL is required
        if (input.type !== 'dropdown' && input.type !== 'mega_menu' && !input.url) {
            throw new ApiError('URL is required for this navigation type', {
                status: 400
            });
        }
        return this.navRepo.createItem(orgId, input);
    }
    /**
     * Update a navigation item
     */
    async updateItem(orgId, id, input) {
        const existing = await this.navRepo.getItemById(orgId, id);
        if (!existing) {
            throw new ApiError('Navigation item not found', { status: 404 });
        }
        // Validate type if provided
        if (input.type) {
            const validTypes = ['internal', 'external', 'dropdown', 'mega_menu'];
            if (!validTypes.includes(input.type)) {
                throw new ApiError('Invalid navigation type', { status: 400 });
            }
        }
        // Validate position if provided
        if (input.position) {
            const validPositions = ['left', 'right', 'mobile', 'footer'];
            if (!validPositions.includes(input.position)) {
                throw new ApiError('Invalid navigation position', { status: 400 });
            }
        }
        return this.navRepo.updateItem(orgId, id, input);
    }
    /**
     * Get navigation item by ID
     */
    async getItemById(orgId, id) {
        return this.navRepo.getItemById(orgId, id);
    }
    /**
     * Get navigation items with filtering
     */
    async getItems(orgId, filters = {}) {
        return this.navRepo.getItems(orgId, filters);
    }
    /**
     * Delete a navigation item
     */
    async deleteItem(orgId, id) {
        const item = await this.navRepo.getItemById(orgId, id);
        if (!item) {
            throw new ApiError('Navigation item not found', { status: 404 });
        }
        return this.navRepo.deleteItem(orgId, id);
    }
    /**
     * Reorder navigation items
     */
    async reorderItems(orgId, position, itemIds) {
        // Validate position
        const validPositions = ['left', 'right', 'mobile', 'footer'];
        if (!validPositions.includes(position)) {
            throw new ApiError('Invalid navigation position', { status: 400 });
        }
        // Validate all items exist and belong to this org
        const items = await this.navRepo.getItems(orgId, { position });
        const existingIds = items.map((item) => item.id);
        for (const id of itemIds) {
            if (!existingIds.includes(id)) {
                throw new ApiError(`Navigation item ${id} not found in position ${position}`, {
                    status: 404
                });
            }
        }
        await this.navRepo.reorderItems(orgId, itemIds);
        return this.navRepo.getItems(orgId, { position });
    }
    /**
     * Duplicate a navigation item
     */
    async duplicateItem(orgId, id) {
        const item = await this.navRepo.getItemById(orgId, id);
        if (!item) {
            throw new ApiError('Navigation item not found', { status: 404 });
        }
        const input = {
            label: `${item.label} (Copy)`,
            type: item.type,
            position: item.position,
            visible: item.visible,
            order_index: item.order_index,
            dropdown_items: item.dropdown_items,
            target: item.target
        };
        if (item.url !== null)
            input.url = item.url;
        if (item.icon !== null)
            input.icon = item.icon;
        if (item.css_classes !== null)
            input.css_classes = item.css_classes;
        return this.navRepo.createItem(orgId, input);
    }
    /**
     * Toggle visibility of a navigation item
     */
    async toggleVisibility(orgId, id) {
        const item = await this.navRepo.getItemById(orgId, id);
        if (!item) {
            throw new ApiError('Navigation item not found', { status: 404 });
        }
        return this.navRepo.updateItem(orgId, id, {
            visible: !item.visible
        });
    }
}
//# sourceMappingURL=navigation.js.map