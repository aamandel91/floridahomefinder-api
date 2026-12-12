export declare function isEmbeddedDataImageUrl(value: unknown): value is string;
/** Public origin for self-hosted CTA files (no trailing slash). */
export declare function ctaAssetPublicOrigin(): string;
/**
 * Store an uploaded image and return an HTTPS (or site API) URL — never a data URL.
 */
export declare function storeCtaImage(buffer: Buffer, mime: string, originalName: string): Promise<string>;
/** Convert a legacy `data:image/...;base64,` value to a stored file URL. */
export declare function migrateDataImageUrl(dataUrl: string): Promise<string>;
export declare function ctaAssetFilePath(filename: string): string | null;
//# sourceMappingURL=ctaImageStorage.d.ts.map