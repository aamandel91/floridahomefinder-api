import type { ClubDocument } from '../types/clubContent.js';
/** Gated HOA PDFs must not ship download URLs on the public club payload. */
export declare function redactGatedClubDocuments(documents: ClubDocument[] | null | undefined): ClubDocument[];
export declare function gatedClubDocumentsWithUrls(documents: ClubDocument[] | null | undefined): ClubDocument[];
//# sourceMappingURL=clubDocumentsPublic.d.ts.map