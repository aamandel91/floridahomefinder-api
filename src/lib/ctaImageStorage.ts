import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

import { uploadToCloudinary } from '../utils/cloudinary.js'

const CTA_UPLOAD_DIR = path.join(process.cwd(), 'uploads', 'cta')

export function isEmbeddedDataImageUrl(value: unknown): value is string {
  return typeof value === 'string' && /^data:image\/[a-z0-9.+-]+;base64,/i.test(value)
}

function cloudinaryConfigured(): boolean {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET,
  )
}

/** Public origin for self-hosted CTA files (no trailing slash). */
export function ctaAssetPublicOrigin(): string {
  const raw =
    process.env.API_URL ||
    process.env.SITE_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:8080'
  return raw.replace(/\/$/, '')
}

function extForMime(mime: string): string {
  const map: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
  }
  return map[mime.toLowerCase()] ?? 'jpg'
}

function parseDataImageUrl(dataUrl: string): { buffer: Buffer; mime: string } {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl)
  if (!match) throw new Error('Invalid data image URL')
  return { mime: match[1], buffer: Buffer.from(match[2], 'base64') }
}

async function saveToDisk(
  buffer: Buffer,
  mime: string,
): Promise<{ filename: string; publicUrl: string }> {
  await mkdir(CTA_UPLOAD_DIR, { recursive: true })
  const filename = `${randomUUID()}.${extForMime(mime)}`
  await writeFile(path.join(CTA_UPLOAD_DIR, filename), buffer)
  const publicUrl = `${ctaAssetPublicOrigin()}/api/public-settings/cta-assets/${filename}`
  return { filename, publicUrl }
}

/**
 * Store an uploaded image and return an HTTPS (or site API) URL — never a data URL.
 */
export async function storeCtaImage(
  buffer: Buffer,
  mime: string,
  originalName: string,
): Promise<string> {
  if (cloudinaryConfigured()) {
    const result = await uploadToCloudinary(buffer, originalName || 'cta', 'cta')
    return result.secure_url
  }
  const { publicUrl } = await saveToDisk(buffer, mime)
  return publicUrl
}

/** Convert a legacy `data:image/...;base64,` value to a stored file URL. */
export async function migrateDataImageUrl(dataUrl: string): Promise<string> {
  const { buffer, mime } = parseDataImageUrl(dataUrl)
  return storeCtaImage(buffer, mime, 'migrated')
}

export function ctaAssetFilePath(filename: string): string | null {
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return null
  return path.join(CTA_UPLOAD_DIR, filename)
}