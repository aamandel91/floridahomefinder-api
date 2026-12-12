export interface CloudinaryUploadResult {
    public_id: string;
    url: string;
    secure_url: string;
    width: number;
    height: number;
    format: string;
    bytes: number;
}
export interface CloudinaryTransformUrl {
    url: string;
    webpUrl: string;
    thumbnailUrl: string;
}
/**
 * Upload file to Cloudinary with automatic WebP conversion
 */
export declare function uploadToCloudinary(fileBuffer: Buffer, fileName: string, folder?: string): Promise<CloudinaryUploadResult>;
/**
 * Delete file from Cloudinary by public ID
 */
export declare function deleteFromCloudinary(publicId: string): Promise<void>;
/**
 * Generate Cloudinary image URLs with transformations
 */
export declare function generateCloudinaryUrls(publicId: string): CloudinaryTransformUrl;
/**
 * Get optimized image URL for different use cases
 */
export declare function getOptimizedImageUrl(publicId: string, width?: number, height?: number, crop?: string): string;
//# sourceMappingURL=cloudinary.d.ts.map