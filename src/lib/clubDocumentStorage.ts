import { uploadToCloudinary } from '../utils/cloudinary.js'

const CLUB_DOC_MAX_BYTES = 15 * 1024 * 1024

function cloudinaryConfigured(): boolean {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET,
  )
}

export function formatClubDocumentFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function decodeClubDocumentBase64(input: string): Buffer {
  const data = input.includes(',') ? (input.split(',').pop() ?? '') : input
  if (!data.trim()) throw new Error('file_base64 is empty')
  return Buffer.from(data, 'base64')
}

export function assertAllowedClubDocumentFile(fileName: string, size: number): void {
  if (size > CLUB_DOC_MAX_BYTES) {
    throw new Error('File must be smaller than 15MB')
  }
  const lower = fileName.toLowerCase()
  if (lower.endsWith('.svg')) {
    throw new Error('SVG files are not supported')
  }
  const ok =
    lower.endsWith('.pdf') ||
    lower.endsWith('.mp4') ||
    /\.(jpe?g|png|gif|webp)$/i.test(lower)
  if (!ok) {
    throw new Error('Allowed file types: PDF, image (jpg/png/gif/webp), or MP4')
  }
}

/**
 * Upload a club document to Cloudinary (folder clubs/{clubId}) or use an existing HTTPS URL.
 */
export async function resolveClubDocumentUrl(
  clubId: string,
  url: string | undefined,
  fileBase64: string | undefined,
  fileName: string | undefined,
): Promise<{ url: string; fileSize?: string }> {
  if (url?.trim()) {
    return { url: url.trim() }
  }
  if (!fileBase64?.trim()) {
    throw new Error('Provide url or file_base64')
  }
  if (!cloudinaryConfigured()) {
    throw new Error(
      'File upload requires Cloudinary (CLOUDINARY_* env). Host the file elsewhere and pass url.',
    )
  }
  const name = fileName?.trim() || 'document.pdf'
  const buffer = decodeClubDocumentBase64(fileBase64)
  assertAllowedClubDocumentFile(name, buffer.length)
  const result = await uploadToCloudinary(buffer, name, `clubs/${clubId}`)
  return {
    url: result.secure_url,
    fileSize: formatClubDocumentFileSize(result.bytes),
  }
}