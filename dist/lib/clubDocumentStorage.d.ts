export declare function formatClubDocumentFileSize(bytes: number): string;
export declare function decodeClubDocumentBase64(input: string): Buffer;
export declare function assertAllowedClubDocumentFile(fileName: string, size: number): void;
/**
 * Upload a club document to Cloudinary (folder clubs/{clubId}) or use an existing HTTPS URL.
 */
export declare function resolveClubDocumentUrl(clubId: string, url: string | undefined, fileBase64: string | undefined, fileName: string | undefined): Promise<{
    url: string;
    fileSize?: string;
}>;
//# sourceMappingURL=clubDocumentStorage.d.ts.map