/**
 * Keep in sync with frontend `src/utils/clubs/livingGuideBlocks.ts`.
 * Question-style H3 blocks that compose into club `guideContent`.
 */
export const emptyLivingGuideBlocks = () => ({
    lifestyle: '',
    homes: '',
    nearby: '',
});
/** Short display name for H3s that drop “Country Club” / “Club”. */
export function shortClubLabel(clubName) {
    const trimmed = clubName.trim();
    if (!trimmed)
        return 'this club';
    return (trimmed
        .replace(/\s+Country Club$/i, '')
        .replace(/\s+Golf Club$/i, '')
        .replace(/\s+Club$/i, '')
        .trim() || trimmed);
}
export function livingGuideHeadings(clubName) {
    const full = clubName.trim() || 'this club';
    const short = shortClubLabel(full);
    return {
        lifestyle: `What is it like to live in ${full}?`,
        homes: `What types of homes are in ${short}?`,
        nearby: `Where is ${short} and what is nearby?`,
    };
}
const isBlankHtml = (html) => !html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .trim();
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const normalizeHeading = (s) => s
    .toLowerCase()
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
function matchLivingGuideKey(headingText) {
    const t = normalizeHeading(headingText);
    if (/what is it like to live/.test(t))
        return 'lifestyle';
    if (/what types of homes/.test(t))
        return 'homes';
    if (/where is .+ and what is nearby|what is nearby/.test(t))
        return 'nearby';
    return null;
}
/** Build stored guide HTML with question-style H3s (pros/cons/best-for stay separate fields). */
export function composeLivingGuideContent(blocks, clubName) {
    const headings = livingGuideHeadings(clubName);
    const parts = [];
    Object.keys(headings).forEach((key) => {
        const body = blocks[key] ?? '';
        if (isBlankHtml(body))
            return;
        parts.push(`<h3>${escapeHtml(headings[key])}</h3>${body}`);
    });
    return parts.join('');
}
/**
 * Split stored guide HTML back into the three admin editors.
 * Matches our H3 question stems; otherwise puts the whole guide in `lifestyle`.
 */
export function splitLivingGuideContent(html, _clubName) {
    const raw = (html ?? '').trim();
    if (!raw)
        return emptyLivingGuideBlocks();
    const h3Re = /<h3\b[^>]*>([\s\S]*?)<\/h3>/gi;
    const hits = [];
    let m;
    while ((m = h3Re.exec(raw))) {
        const key = matchLivingGuideKey(m[1]);
        if (key)
            hits.push({ key, start: m.index, end: m.index + m[0].length });
    }
    if (!hits.length) {
        return { lifestyle: raw, homes: '', nearby: '' };
    }
    hits.sort((a, b) => a.start - b.start);
    const out = emptyLivingGuideBlocks();
    hits.forEach((hit, i) => {
        const bodyStart = hit.end;
        const bodyEnd = i + 1 < hits.length ? hits[i + 1].start : raw.length;
        out[hit.key] = raw.slice(bodyStart, bodyEnd).trim();
    });
    return out;
}
//# sourceMappingURL=livingGuideBlocks.js.map