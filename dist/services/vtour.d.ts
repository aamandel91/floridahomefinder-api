import { VtourCreateDto, VtourUpdateDto } from '../validate/vtour.js';
import { VtourRepository } from '../repository/vtour.js';
export default class VtourService {
    private repo;
    constructor(repo: VtourRepository);
    create(params: VtourCreateDto): Promise<{
        id: string;
        owner_id: number;
        data: unknown;
        created_at: Date;
        updated_at: Date;
    }[]>;
    update(params: VtourUpdateDto): Promise<number>;
    remove(id: string): Promise<number>;
    getOne(id: string): Promise<{
        id: string;
        owner_id: number;
        data: unknown;
        created_at: Date;
        updated_at: Date;
    }>;
}
//# sourceMappingURL=vtour.d.ts.map