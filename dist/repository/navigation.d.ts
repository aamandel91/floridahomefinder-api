import type { NavigationItem, CreateNavigationItemInput, UpdateNavigationItemInput, NavigationFilters } from '../types/navigation.js';
export declare class NavigationRepository {
    createItem(orgId: bigint, input: CreateNavigationItemInput): Promise<NavigationItem>;
    updateItem(orgId: bigint, id: bigint, input: UpdateNavigationItemInput): Promise<NavigationItem>;
    getItemById(orgId: bigint, id: bigint): Promise<NavigationItem | null>;
    getItems(orgId: bigint, filters?: NavigationFilters): Promise<NavigationItem[]>;
    deleteItem(orgId: bigint, id: bigint): Promise<boolean>;
    reorderItems(orgId: bigint, itemIds: bigint[]): Promise<void>;
    private formatItem;
}
//# sourceMappingURL=navigation.d.ts.map