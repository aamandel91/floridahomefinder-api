export interface RepliersFilters {
    city?: string[];
    area?: string[];
    neighborhood?: string[];
    zip?: string[];
    map?: [number, number][][];
    minPrice?: number;
    maxPrice?: number;
    minBeds?: number;
    maxBeds?: number;
    minBaths?: number;
    maxBaths?: number;
    class?: string[];
    propertyType?: string[];
    status?: string[];
    sortBy?: string;
}
/**
 * Admin-managed city (formerly called "Area").
 *
 * The document is stored in the `areas` collection; the field name
 * `Club.areaId` also survives for backward compatibility.
 */
export interface City {
    id: string;
    orgId?: string;
    name: string;
    slug: string;
    county: string | null;
    description: string | null;
    imageUrl: string | null;
    guideContent: string | null;
    guideTitle: string | null;
    features: string[];
    boundary: [number, number][][] | null;
    excludeBoundary: [number, number][][] | null;
    repliersFilters: RepliersFilters;
    featured: boolean;
    orderIndex: number;
    status: 'draft' | 'published';
    metaTitle: string | null;
    metaDescription: string | null;
    createdAt: Date;
    updatedAt: Date;
    /** True when the city has real authored content (description/guide/image). */
    hasContent?: boolean;
}
/** Legacy alias — an Area and an admin-managed City are the same document. */
export type Area = City;
export interface CreateCityInput {
    name: string;
    slug?: string;
    county?: string;
    description?: string;
    imageUrl?: string;
    guideContent?: string;
    guideTitle?: string;
    features?: string[];
    boundary?: [number, number][][];
    excludeBoundary?: [number, number][][];
    repliersFilters?: RepliersFilters;
    featured?: boolean;
    orderIndex?: number;
    status?: 'draft' | 'published';
    metaTitle?: string;
    metaDescription?: string;
}
export type UpdateCityInput = Partial<CreateCityInput>;
export interface CityFilters {
    status?: 'draft' | 'published';
    featured?: boolean;
    withContentOnly?: boolean;
    limit?: number;
    offset?: number;
}
export type CreateAreaInput = CreateCityInput;
export type UpdateAreaInput = UpdateCityInput;
export type AreaFilters = CityFilters;
//# sourceMappingURL=area.d.ts.map