const communities = {};
export default communities;
export const revComunities = {};
for (const [community, districts] of Object.entries(communities)) {
    for (const district of districts) {
        revComunities[district] = community;
    }
}
//# sourceMappingURL=communities.js.map