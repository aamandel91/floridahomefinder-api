/** Human-readable fees verification date for club fees section / preview. */
export function formatFeesVerifiedOn(value) {
    const raw = value?.trim();
    if (!raw)
        return null;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) {
        return new Intl.DateTimeFormat('en-US', {
            month: 'long',
            day: 'numeric',
            year: 'numeric',
            timeZone: 'UTC',
        }).format(new Date(parsed));
    }
    const yearOnly = raw.match(/^(20\d{2})$/);
    if (yearOnly)
        return yearOnly[1];
    return raw;
}
//# sourceMappingURL=formatFeesVerifiedOn.js.map