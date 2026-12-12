import type { Logger } from 'pino';
import mongoose from 'mongoose';
import type { AppConfig } from '../config.js';
import AdminSettingsService from './adminSettings.js';
import { type MlsSubdivisionCurationMap, type MlsSubdivisionConfidence } from '../types/mlsSubdivisionCuration.js';
export type RebuildOptions = {
    /** Run OpenAI label pass on the messiest clusters. Default true. */
    llm?: boolean;
    /** Max clusters to send to OpenAI. Default 300. */
    llmLimit?: number;
    updatedBy?: string;
};
/** Sortable columns for the admin groups table. */
export declare const MLS_SUBDIVISION_GROUP_SORT_FIELDS: readonly ["label", "rawCount", "activeCount", "confidence", "hidden", "updatedAt"];
export type MlsSubdivisionGroupSortField = (typeof MLS_SUBDIVISION_GROUP_SORT_FIELDS)[number];
/** Sortable columns for the admin raw-spellings table. */
export declare const MLS_SUBDIVISION_RAW_SORT_FIELDS: readonly ["raw", "label", "confidence", "hidden", "activeCount", "updatedAt"];
export type MlsSubdivisionRawSortField = (typeof MLS_SUBDIVISION_RAW_SORT_FIELDS)[number];
export declare const MLS_SUBDIVISION_CONFIDENCES: readonly ["rule", "llm", "reviewed", "manual"];
/**
 * Curates MLS subdivisions for the admin-configured search area and persists
 * them to Mongo (per-group docs + AdminSetting snapshot for the public picker).
 */
export default class MlsSubdivisionCurationService {
    private logger;
    private config;
    private adminSettings;
    constructor(logger: Logger, config: AppConfig, adminSettings: AdminSettingsService);
    getCurationMap(): Promise<MlsSubdivisionCurationMap>;
    saveCurationMap(map: MlsSubdivisionCurationMap, updatedBy?: string): Promise<MlsSubdivisionCurationMap>;
    /** List groups for admin UI (paginated, filterable, sortable). */
    listGroups(opts?: {
        hidden?: boolean;
        q?: string;
        city?: string;
        clubId?: string;
        confidence?: MlsSubdivisionConfidence;
        /** When true, only admin-authored map/rules (and legacy manual) groups. */
        manualOnly?: boolean;
        sortBy?: MlsSubdivisionGroupSortField;
        sortDir?: 'asc' | 'desc';
        limit?: number;
        skip?: number;
    }): Promise<{
        total: number;
        items: {
            id: string;
            label: string;
            raw: string[];
            definitionType: string;
            rawRules: Array<{
                op: "contains";
                value: string;
            }>;
            clubId: string;
            cities: string[];
            confidence: MlsSubdivisionConfidence;
            hidden: boolean;
            activeCount: number;
            updatedAt: Date;
        }[];
    }>;
    /**
     * Raw-level rows for the admin "Raw names" view: every MLS spelling with the
     * group (label) it currently belongs to. Powers multi-select re-grouping.
     */
    listRaws(opts?: {
        hidden?: boolean;
        q?: string;
        city?: string;
        confidence?: MlsSubdivisionConfidence;
        sortBy?: MlsSubdivisionRawSortField;
        sortDir?: 'asc' | 'desc';
        limit?: number;
        skip?: number;
    }): Promise<{
        total: number;
        items: {
            raw: string;
            groupId: string;
            label: string;
            cities: string[];
            confidence: MlsSubdivisionConfidence;
            hidden: boolean;
            activeCount: number;
            updatedAt: Date;
        }[];
    }>;
    /**
     * Move raw MLS spellings into a target group (merge semantics):
     * - each spelling is $pull-ed from whichever other group currently holds it
     * - groups left with zero spellings are deleted (raw[] must be non-empty)
     * - target gains the spellings + the union of contributing groups' cities
     * - picker/search see the move immediately (Mongo is the picker's source)
     */
    moveRaws(targetGroupId: string, raws: string[], updatedBy?: string): Promise<{
        target: {
            id: string;
            label: string;
            raw: string[];
            cities: string[];
            clubId: string | null;
            confidence: MlsSubdivisionConfidence;
            hidden: boolean;
            activeCount: number;
        } | null;
        moved: number;
        removedFrom: number;
        deletedEmptyGroups: number;
    }>;
    /**
     * Assign a group (and its content doc, if any) to a parent club — or detach
     * it with null. Keeps SubdivisionContent.clubId in sync so the nested
     * /{city}/{club}/{subdivision} URL gate and the club page's subdivision
     * links follow the assignment immediately. clubId is not part of the
     * picker snapshot, so no snapshot refresh is needed here.
     */
    private assignClub;
    /**
     * Move raw spellings into a brand-new label (choose-label dialog → "Create
     * new"). Same merge semantics as moveRaws; if a group with this exact
     * label already exists, the spellings simply move into it instead.
     * When clubId is supplied the (new or existing) label is assigned to that
     * club — this is the club page's "group raw into a label" quick-create.
     */
    moveRawsToNewLabel(label: string, raws: string[], updatedBy?: string, clubId?: string | null): Promise<{
        target: {
            id: string;
            label: string;
            raw: string[];
            cities: string[];
            clubId: string | null;
            confidence: MlsSubdivisionConfidence;
            hidden: boolean;
            activeCount: number;
        } | null;
        moved: number;
        removedFrom: number;
        deletedEmptyGroups: number;
        created: boolean;
    }>;
    /**
     * Bulk hide/unhide every label that contains at least one of the given raw
     * spellings (raw-view multi-select). Hiding is label-level, so unselected
     * spellings sharing a label with a selected one are hidden too — the
     * caller surfaces the affected label count for honesty.
     */
    bulkSetHiddenByRaws(raws: string[], hidden: boolean, updatedBy?: string): Promise<{
        labels: number;
        hidden: boolean;
    }>;
    /** Bulk delete labels (labels-view multi-select). */
    bulkDeleteGroups(ids: string[], updatedBy?: string): Promise<{
        deleted: number;
    }>;
    /**
     * City options for admin multi-select (search area + cities already on groups).
     */
    listCityOptions(): Promise<string[]>;
    /**
     * Raw MLS address.neighborhood spellings for admin multi-select.
     * Typeahead only (min 2 chars); results capped for Autocomplete responsiveness.
     */
    listRawNameOptions(opts?: {
        q?: string;
        limit?: number;
    }): Promise<{
        names: string[];
    }>;
    /**
     * Picker source of truth: curated visible groups for one or more cities.
     * This is what the Subdivision / Community filter must show.
     */
    listPickerGroups(cities: string[]): Promise<{
        groups: Array<{
            label: string;
            raw: string[];
            cities: string[];
            activeCount: number;
            confidence: MlsSubdivisionConfidence;
        }>;
    }>;
    private normalizeRawList;
    private normalizeCityList;
    private refreshSnapshot;
    private normalizeRawRules;
    /**
     * Preview MLS neighborhood names matching all "contains" rules in the given cities.
     */
    previewRawRules(input: {
        cities: string[];
        rawRules: Array<{
            op?: string;
            value?: string;
        }>;
        limit?: number;
    }): Promise<{
        names: string[];
        total: number;
        activeCount: number;
    }>;
    private rawNameMatchesRules;
    /** Manually create a curated chip (admin). */
    createGroup(input: {
        label: string;
        raw?: string[];
        cities?: string[];
        hidden?: boolean;
        confidence?: MlsSubdivisionConfidence;
        activeCount?: number;
        /** Optional parent club — set when creating from a club page. */
        clubId?: string | null;
        definitionType?: 'map' | 'rules';
        rawRules?: Array<{
            op?: string;
            value?: string;
        }>;
        boundary?: [number, number][][] | null;
        excludeBoundary?: [number, number][][] | null;
    }, updatedBy?: string): Promise<{
        id: string;
        label: string;
        raw: string[];
        definitionType: "map" | "rules";
        rawRules: any[] | mongoose.Types.DocumentArray<{
            op: "contains";
            value?: string;
        }, mongoose.Types.Subdocument<mongoose.mongo.BSON.ObjectId, any, {
            op: "contains";
            value?: string;
        }> & {
            op: "contains";
            value?: string;
        }>;
        cities: string[];
        clubId: string;
        confidence: MlsSubdivisionConfidence;
        hidden: boolean;
        activeCount: number;
    }>;
    /** Patch one group (admin customization). */
    updateGroup(id: string, patch: {
        label?: string;
        raw?: string[];
        cities?: string[];
        hidden?: boolean;
        confidence?: MlsSubdivisionConfidence;
        /** Assign/unassign the parent club (null detaches). */
        clubId?: string | null;
    }, updatedBy?: string): Promise<{
        id: string;
        label: string;
        raw: string[];
        cities: string[];
        clubId: string;
        confidence: MlsSubdivisionConfidence;
        hidden: boolean;
        activeCount: number;
    }>;
    /** Mirrors frontend displayNameToSlug (templateEngine). */
    private slugifyLabel;
    private serializeContent;
    /**
     * Admin editor payload: the curation group + its content doc (if any) +
     * the slug the public page would resolve.
     */
    getGroupContent(groupId: string): Promise<{
        group: {
            id: string;
            label: string;
            raw: string[];
            definitionType: string;
            rawRules: Array<{
                op: "contains";
                value: string;
            }>;
            clubId: string;
            cities: string[];
            confidence: MlsSubdivisionConfidence;
            hidden: boolean;
            activeCount: number;
        };
        content: {
            id: string;
            slug: any;
            label: any;
            clubId: string;
            cities: any;
            description: any;
            imageUrl: any;
            guideTitle: any;
            guideContent: any;
            amenities: any;
            boundary: [number, number][][];
            excludeBoundary: [number, number][][];
            featured: boolean;
            status: "draft" | "published";
            orderIndex: any;
            metaTitle: any;
            metaDescription: any;
        };
        slug: string;
    }>;
    /**
     * Create/update the content doc for a group. Also syncs the group's label
     * and cities when the admin edits them here, so the picker chip, the
     * page, and the curation tables stay consistent. Keyed by slug so content
     * survives curation rebuilds.
     */
    upsertGroupContent(groupId: string, input: {
        label: string;
        slug: string;
        clubId?: string | null;
        cities: string[];
        description?: string;
        imageUrl?: string;
        guideTitle?: string;
        guideContent?: string;
        amenities?: string[];
        boundary?: [number, number][][] | null;
        excludeBoundary?: [number, number][][] | null;
        featured?: boolean;
        status?: 'draft' | 'published';
        orderIndex?: number;
        metaTitle?: string;
        metaDescription?: string;
    }, updatedBy?: string): Promise<{
        group: {
            id: string;
            label: string;
            raw: string[];
            clubId: string;
            cities: string[];
            confidence: MlsSubdivisionConfidence;
            hidden: boolean;
            activeCount: number;
        };
        content: {
            id: string;
            slug: any;
            label: any;
            clubId: string;
            cities: any;
            description: any;
            imageUrl: any;
            guideTitle: any;
            guideContent: any;
            amenities: any;
            boundary: [number, number][][];
            excludeBoundary: [number, number][][];
            featured: boolean;
            status: "draft" | "published";
            orderIndex: any;
            metaTitle: any;
            metaDescription: any;
        };
        slug: string;
    }>;
    /**
     * Public resolution for the nested /{city}/{club}/{subdivision} page:
     * - content: the published content doc (null → the page falls back to the
     *   enhanced default layout)
     * - group: the curation group behind this slug — its raw[] spellings are
     *   the MLS neighborhood values the listings/stats queries must filter by,
     *   so a curated multi-spelling label counts every variant (same guarantee
     *   as the search-page picker).
     *
     * When `clubId` is supplied the document must belong to that club, which
     * is what makes the nested URL authoritative — a subdivision cannot be
     * reached under a club it is not assigned to.
     */
    getPublicContentBySlug(slug: string, clubId?: string | null): Promise<{
        content: ReturnType<MlsSubdivisionCurationService['serializeContent']>;
        group: {
            label: string;
            raw: string[];
            clubId: string | null;
            cities: string[];
            activeCount: number;
        } | null;
    }>;
    /**
     * Resolve the curation group behind a subdivision slug. Prefers the content
     * document's label, falls back to the slug's display-name form (hyphens
     * tolerated as spaces either way).
     */
    private findGroupForSlug;
    /**
     * Published subdivisions assigned to a club, for the club page's
     * "Subdivisions in {club}" section.
     *
     * Applies the parent-page content gate: published AND at least one rich
     * field filled in. Falls back to every published subdivision when nothing
     * has been authored yet, so the section is not silently empty.
     */
    listByClub(clubId: string): Promise<Array<{
        id: string;
        slug: string;
        label: string;
        description: string;
        imageUrl: string;
        amenities: string[];
        activeCount: number;
        orderIndex: number;
    }>>;
    /**
     * Full rebuild: pull every address.neighborhood in the admin search area,
     * cluster (+ optional OpenAI), write Mongo groups + AdminSetting snapshot.
     */
    rebuild(options?: RebuildOptions): Promise<MlsSubdivisionCurationMap>;
    private buildMapFromDocuments;
    private loadSearchAreaGeo;
    private repliersHeaders;
    /** Apply search-area counties / polygon / bounds to a params object. */
    private applySearchAreaParams;
    /**
     * Cities inside the admin search area (Repliers city aggregate).
     * Used to fan out neighborhood aggregates past the ~1000-bucket cap.
     */
    private fetchSearchAreaCities;
    private sleep;
    private fetchNeighborhoodsForScope;
    /**
     * Every raw address.neighborhood → count + cities in the admin search area.
     * Fans out per city so we are not capped at Repliers' ~1000 aggregate buckets.
     */
    private fetchRawNeighborhoodAggregates;
    private refineLabelsWithLlm;
}
//# sourceMappingURL=mlsSubdivisionCuration.d.ts.map