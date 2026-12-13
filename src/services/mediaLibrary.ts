/**
 * Image library rules, kept free of Mongo/Cloudinary so they can be tested.
 */
export const MEDIA_MAX_BYTES = 15 * 1024 * 1024
export const MEDIA_FOLDERS = ['library', 'areas', 'team', 'blog', 'clubs', 'subdivisions'] as const

const ALLOWED = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'application/pdf',
  'video/mp4',
])

/** null when allowed, else the message for the admin. SVG is refused (script risk). */
export function mediaUploadError(file: { mimetype: string; size: number; originalname: string }): string | null {
  if (file.size > MEDIA_MAX_BYTES) return 'Files must be 15 MB or smaller.'
  if (file.originalname.toLowerCase().endsWith('.svg')) return 'SVG files are not supported.'
  if (!ALLOWED.has(file.mimetype.toLowerCase())) return 'Use a JPG, PNG, GIF, WebP, PDF or MP4 file.'
  return null
}

export function mediaFolder(value: unknown): string {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return (MEDIA_FOLDERS as readonly string[]).includes(v) ? v : 'library'
}

export function safeFileName(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  return (base || 'file').slice(0, 60)
}

export function cloudinaryConfigured(): boolean {
  return Boolean(
    process.env['CLOUDINARY_CLOUD_NAME'] &&
      process.env['CLOUDINARY_API_KEY'] &&
      process.env['CLOUDINARY_API_SECRET'],
  )
}
