import { NavigationRepository } from '../repository/navigation.js';
import type { NavigationItem, CreateNavigationItemInput, UpdateNavigationItemInput, NavigationFilters } from '../types/navigation.js';
export declare class NavigationService {
    private navRepo;
    constructor(navRepo: NavigationRepository);
    /**
     * Create a new navigation item
     */
    createItem(orgId: bigint, input: CreateNavigationItemInput): Promise<NavigationItem>;
    /**
     * Update a navigation item
     */
    updateItem(orgId: bigint, id: bigint, input: UpdateNavigationItemInput): Promise<NavigationItem>;
    /**
     * Get navigation item by ID
     */
    getItemById(orgId: bigint, id: bigint): Promise<NavigationItem | null>;
    /**
     * Get navigation items with filtering
     */
    getItems(orgId: bigint, filters?: NavigationFilters): Promise<NavigationItem[]>;
    /**
     * Delete a navigation item
     */
    deleteItem(orgId: bigint, id: bigint): Promise<boolean>;
    /**
     * Reorder navigation items
     */
    reorderItems(orgId: bigint, position: string, itemIds: bigint[]): Promise<NavigationItem[]>;
    /**
     * Duplicate a navigation item
     */
    duplicateItem(orgId: bigint, id: bigint): Promise<NavigationItem>;
    /**
     * Toggle visibility of a navigation item
     */
    toggleVisibility(orgId: bigint, id: bigint): Promise<NavigationItem>;
}
//# sourceMappingURL=navigation.d.ts.map