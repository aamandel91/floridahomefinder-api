export declare enum VtourLinkType {
    youtube = "youtube",
    text = "text"
}
export interface VtourLinks {
    type: VtourLinkType;
    title: string;
    url: string;
}
export declare class VtourRepository {
    create(params: {
        id: string;
        owner_id: number;
        data: unknown;
    }): Promise<{
        id: string;
        owner_id: number;
        data: unknown;
        created_at: Date;
        updated_at: Date;
    }[]>;
    remove(id: string): Promise<number>;
    update(id: string, params: {
        data?: unknown;
    }): Promise<number>;
    getOne(id: string): Promise<{
        id: string;
        owner_id: number;
        data: unknown;
        created_at: Date;
        updated_at: Date;
    }>;
    private toRow;
}
//# sourceMappingURL=vtour.d.ts.map