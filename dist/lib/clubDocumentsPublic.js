/** Gated HOA PDFs must not ship download URLs on the public club payload. */
export function redactGatedClubDocuments(documents) {
    if (!documents?.length)
        return [];
    return documents.map((doc) => {
        const access = doc.access === 'public' ? 'public' : 'gated';
        if (access === 'public' && doc.url?.trim())
            return { ...doc, access: 'public' };
        return {
            ...doc,
            access: 'gated',
            url: '',
        };
    });
}
export function gatedClubDocumentsWithUrls(documents) {
    if (!documents?.length)
        return [];
    return documents.filter((doc) => doc.title?.trim() &&
        doc.url?.trim() &&
        (doc.access ?? 'gated') !== 'public');
}
//# sourceMappingURL=clubDocumentsPublic.js.map