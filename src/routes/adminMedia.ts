import { Router, type Request, type Response, type NextFunction } from 'express'
import multer from 'multer'
import { v2 as cloudinary } from 'cloudinary'

import { MediaAssetModel } from '../models/MediaAsset.js'
import { uploadToCloudinary } from '../utils/cloudinary.js'
import {
  MEDIA_MAX_BYTES,
  cloudinaryConfigured,
  mediaFolder,
  mediaUploadError,
  safeFileName,
} from '../services/mediaLibrary.js'

/**
 * Image library (mounted under /admin, admin only). Every admin upload goes
 * to Cloudinary and is listed here. Render's disk is wiped on each deploy,
 * so without Cloudinary keys uploads are refused instead of breaking later.
 */
const router = Router()

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MEDIA_MAX_BYTES } })

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

router.get('/media/status', (_req: Request, res: Response) => {
  res.json({ cloudinary: cloudinaryConfigured() })
})

router.get('/media', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().slice(0, 80) : ''
    const filter: Record<string, unknown> = {}
    if (q) filter['name'] = { $regex: escapeRegex(q), $options: 'i' }
    if (typeof req.query['folder'] === 'string' && req.query['folder']) {
      filter['folder'] = mediaFolder(req.query['folder'])
    }
    if (req.query['type'] === 'image') filter['resourceType'] = 'image'
    const page = Math.max(1, Number(req.query['page']) || 1)
    const limit = 60
    const [items, total] = await Promise.all([
      MediaAssetModel.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      MediaAssetModel.countDocuments(filter),
    ])
    res.json({ items, total, page, pages: Math.ceil(total / limit) })
  } catch (err) {
    next(err)
  }
})

router.post('/media', upload.single('file'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'No file uploaded.' })
    const problem = mediaUploadError(req.file)
    if (problem) return res.status(400).json({ message: problem })
    if (!cloudinaryConfigured()) {
      return res.status(503).json({
        message: 'Uploads need Cloudinary. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET on Render.',
      })
    }
    const folder = mediaFolder(req.body?.folder)
    const result = (await uploadToCloudinary(
      req.file.buffer,
      safeFileName(req.file.originalname),
      `fhf/${folder}`,
    )) as Awaited<ReturnType<typeof uploadToCloudinary>> & { resource_type?: string }
    const asset = await MediaAssetModel.create({
      url: result.secure_url,
      publicId: result.public_id,
      resourceType: result.resource_type || 'image',
      name: req.file.originalname.slice(0, 200),
      folder,
      mime: req.file.mimetype,
      bytes: result.bytes ?? req.file.size,
      width: result.width,
      height: result.height,
      uploadedBy: req.user?.email,
    })
    res.json({ item: asset.toObject() })
  } catch (err) {
    next(err)
  }
})

/**
 * A signed upload ticket so an admin's browser can send files straight to
 * Cloudinary (used to copy old Sierra blog photos, which only a browser can
 * read). Valid for one hour; files keep their own names in fhf/{folder}.
 */
router.post('/media/upload-signature', (req: Request, res: Response) => {
  if (!cloudinaryConfigured()) {
    return res.status(503).json({ message: 'Cloudinary is not set up on Render.' })
  }
  const params = {
    folder: `fhf/${mediaFolder(req.body?.folder)}`,
    timestamp: Math.round(Date.now() / 1000),
    unique_filename: false,
    use_filename: true,
  }
  const signature = cloudinary.utils.api_sign_request(params, process.env['CLOUDINARY_API_SECRET'] || '')
  res.json({
    ...params,
    signature,
    apiKey: process.env['CLOUDINARY_API_KEY'],
    uploadUrl: `https://api.cloudinary.com/v1_1/${process.env['CLOUDINARY_CLOUD_NAME']}/image/upload`,
  })
})

// Removes the library entry and the Cloudinary file. Pages still using the
// URL will show a broken image, so the admin page asks first.
router.delete('/media/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const asset = await MediaAssetModel.findById(req.params['id']).catch(() => null)
    if (!asset) return res.status(404).json({ message: 'Not found.' })
    if (cloudinaryConfigured()) {
      await cloudinary.uploader.destroy(asset.publicId, { resource_type: asset.resourceType || 'image' })
    }
    await asset.deleteOne()
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

export default router
