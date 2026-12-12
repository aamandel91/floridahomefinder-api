/** Calendar year that starts the membership fee season (from feesVerifiedOn). */
export function feeSeasonStartYear(feesVerifiedOn, now = new Date()) {
    if (feesVerifiedOn?.trim()) {
        const parsed = Date.parse(feesVerifiedOn);
        if (Number.isFinite(parsed)) {
            return new Date(parsed).getUTCFullYear();
        }
        const m = feesVerifiedOn.match(/\b(20\d{2})\b/);
        if (m)
            return Number(m[1]);
    }
    return now.getUTCFullYear();
}
export function clubFeeSeasonLabel(feesVerifiedOn, now = new Date()) {
    const start = feeSeasonStartYear(feesVerifiedOn, now);
    const endShort = String(start + 1).slice(-2);
    return `${start}-${endShort}`;
}
const META_FEE_SUFFIX_RE = /\s*\|\s*(?:20\d{2}(?:-(?:20)?\d{2})?\s+)?Fees\s*$/i;
export function syncClubMetaTitleFeeSeason(metaTitle, club, hasFees) {
    const base = metaTitle?.trim();
    if (!base)
        return undefined;
    if (!hasFees)
        return base;
    if (!META_FEE_SUFFIX_RE.test(base))
        return base;
    const season = clubFeeSeasonLabel(club.feesVerifiedOn);
    const stripped = base.replace(META_FEE_SUFFIX_RE, '').trim();
    return `${stripped} | ${season} Fees`;
}
//# sourceMappingURL=clubFeeSeason.js.map