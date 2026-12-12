import config from '../config.js';
/** Live inventory count for the exact filters heading to the site search (SE3). */
export async function probeAssistantMatchCount(params) {
    const port = config.app.port ?? 8080;
    const base = process.env.INTERNAL_API_URL || `http://127.0.0.1:${port}`;
    const qs = new URLSearchParams();
    qs.set('resultsPerPage', '1');
    const clubSlug = params['clubSlug'];
    for (const [key, value] of Object.entries(params)) {
        if (key === 'clubSlug' || value === '' || value == null)
            continue;
        if (Array.isArray(value))
            value.forEach((v) => qs.append(key, String(v)));
        else
            qs.set(key, String(value));
    }
    try {
        const url = clubSlug
            ? `${base}/api/clubs/slug/${encodeURIComponent(String(clubSlug))}/listings?${qs}`
            : `${base}/api/listings/search?${qs}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
        if (!res.ok)
            return null;
        const data = (await res.json());
        return typeof data.count === 'number' ? data.count : null;
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=aiAssistantSearchProbe.js.map