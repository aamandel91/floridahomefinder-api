declare const communities: DataCommunitiesPlain;
export default communities;
export declare const revComunities: DataCommunitiesReverse;
export interface DataCommunitiesPlain {
    [key: string]: number[];
}
export interface DataCommunitiesReverse {
    [key: number]: string;
}
export interface DataCommunities {
    communities: DataCommunitiesPlain;
    revComunities: DataCommunitiesReverse;
}
//# sourceMappingURL=communities.d.ts.map