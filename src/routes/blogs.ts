import { Router, Request, Response, NextFunction } from 'express'
import { UserRole } from '../constants.js'
import { requireAdminApi } from '../middleware/auth.js'
import { BlogService } from '../services/blogs.js'
import { BlogRepository } from '../repository/blogs.js'
import { BlogModel } from '../models/Blog.js'
import { ApiError } from '../lib/errors.js'
import {
  createBlogSchema,
  updateBlogSchema,
  getBlogSchema,
  listBlogsSchema,
  aiSuggestionsSchema,
  publishBlogSchema,
  deleteBlogSchema,
} from '../validate/blogs.js'

const router = Router()

/** All /blogs/admin/* routes require an admin JWT. */
router.use('/admin', requireAdminApi)


function getService() {
  return new BlogService(new BlogRepository())
}

/**
 * Any admin may edit any post. Author-only editing locked admins out of posts
 * written by another admin or through the MCP (author "mcp:<key name>").
 */
function canEditBlog(
  blog: { author_email: string },
  user: NonNullable<Request['user']>,
): boolean {
  return (
    blog.author_email === user.email ||
    Number(user.role) === UserRole.Root ||
    Number(user.role) === UserRole.Admin
  )
}

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = listBlogsSchema.validate(req.query)
    if (error) {
      return res.status(400).json({ message: error.message })
    }

    const service = getService()
    const result = await service.getBlogs({
      status: 'published',
      limit: value.limit,
      offset: value.offset,
      search: value.search,
      tag: value.tag,
      category: value.category,
    })

    res.json(result)
  } catch (err) {
    next(err)
  }
})

router.get(
  '/featured',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const service = getService()
      const blogs = await service.getFeaturedBlogs(3)
      res.json({ blogs })
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/sitemap',
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      // Read the collection directly. getBlogs() formats ids as BigInt, and a
      // Mongo ObjectId is not a base-10 integer, so that path throws once any
      // post exists and the sitemap comes back empty.
      const rows = await BlogModel.find({ status: 'published' })
        .select('slug updatedAt publishedAt')
        .sort({ publishedAt: -1 })
        .limit(5000)
        .lean()
      const entries = rows
        .filter((b) => b.slug)
        .map((b) => {
          const stamp = b.updatedAt ?? b.publishedAt
          return {
            slug: b.slug,
            lastmod: stamp ? new Date(stamp).toISOString() : null,
          }
        })
      res.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400')
      res.json({ entries })
    } catch (err) {
      next(err)
    }
  },
)

router.get('/tags', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const service = getService()
    const tags = await service.getTags(50)
    res.json({ tags })
  } catch (err) {
    next(err)
  }
})

router.get(
  '/categories',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const service = getService()
      const categories = await service.getCategories()
      res.json({ categories })
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/admin/all',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { error, value } = listBlogsSchema.validate(req.query)
      if (error) {
        return res.status(400).json({ message: error.message })
      }

      const service = getService()
      // Admin list shows all posts (not filtered to the signed-in author).
      const result = await service.getBlogs({
        limit: value.limit,
        offset: value.offset,
        search: value.search,
        tag: value.tag,
        category: value.category,
        status: value.status,
      })

      res.json(result)
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/admin/:id',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { error, value } = getBlogSchema.validate({ id: req.params.id })
      if (error) {
        return res.status(400).json({ message: error.message })
      }

      const service = getService()
      const blog = await service.getBlogById(BigInt(value.id))

      if (!blog) {
        return res.status(404).json({ error: 'Blog not found' })
      }

      if (!canEditBlog(blog, req.user!)) {
        throw new ApiError('Insufficient privileges', 403)
      }

      res.json({ blog })
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/admin/:id/auto-tag',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idParam = req.params.id
      if (!idParam) {
        return res.status(400).json({ message: 'Id is required' })
      }

      const service = getService()
      const blog = await service.getBlogById(BigInt(idParam))
      if (!blog) {
        return res.status(404).json({ error: 'Blog not found' })
      }
      if (!canEditBlog(blog, req.user!)) {
        throw new ApiError('Insufficient privileges', 403)
      }

      const result = await service.runAutoTag(blog)
      const refreshed = await service.getBlogById(blog.id)
      res.json({ result, blog: refreshed })
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/admin/:id/auto-tag/apply',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idParam = req.params.id
      if (!idParam) {
        return res.status(400).json({ message: 'Id is required' })
      }

      const body = (req.body || {}) as {
        accepted?: unknown
        rejected?: unknown
      }
      const accepted = Array.isArray(body.accepted)
        ? body.accepted.filter((t): t is string => typeof t === 'string')
        : []
      const rejected = Array.isArray(body.rejected)
        ? body.rejected.filter((t): t is string => typeof t === 'string')
        : []

      const service = getService()
      const existing = await service.getBlogById(BigInt(idParam))
      if (!existing) {
        return res.status(404).json({ error: 'Blog not found' })
      }
      if (!canEditBlog(existing, req.user!)) {
        throw new ApiError('Insufficient privileges', 403)
      }

      const updated = await service.applyAutoTagDecisions(BigInt(idParam), {
        accepted,
        rejected,
      })
      res.json({ blog: updated })
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/ai/suggestions',
  // Each call runs a paid AI request: admins only.
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { error, value } = aiSuggestionsSchema.validate(req.body)
      if (error) {
        return res.status(400).json({ message: error.message })
      }

      const service = getService()
      const suggestions = await service.generateAISuggestions(
        value.title,
        value.description,
        value.content,
      )

      res.json({ suggestions })
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { error, value } = createBlogSchema.validate(req.body)
      if (error) {
        return res.status(400).json({ message: error.message })
      }

      const service = getService()
      const blog = await service.createBlog({
        ...value,
        author_email: req.user!.email!,
      })

      res.status(201).json({ blog })
    } catch (err) {
      next(err)
    }
  },
)

router.get('/:slug', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const slug = req.params.slug
    if (!slug) {
      return res.status(400).json({ error: 'Slug is required' })
    }

    const service = getService()
    const blog = await service.getBlogBySlug(slug)

    if (!blog) {
      return res.status(404).json({ error: 'Blog not found' })
    }

    if (blog.status !== 'published') {
      return res.status(404).json({ error: 'Blog not available' })
    }

    const related = await service.getRelatedBlogs(blog.id, 3)
    res.json({ blog, related })
  } catch (err) {
    next(err)
  }
})

router.get(
  '/:id/related',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idParam = req.params.id
      if (!idParam) {
        return res.status(400).json({ error: 'Id is required' })
      }

      const service = getService()
      const related = await service.getRelatedBlogs(BigInt(idParam), 5)
      res.json({ related })
    } catch (err) {
      next(err)
    }
  },
)

router.patch(
  '/:id',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { error, value } = updateBlogSchema.validate({
        id: req.params.id,
        ...(req.body as Record<string, unknown>),
      })
      if (error) {
        return res.status(400).json({ message: error.message })
      }

      const service = getService()
      const blog = await service.getBlogById(BigInt(value.id))

      if (!blog) {
        return res.status(404).json({ error: 'Blog not found' })
      }

      if (!canEditBlog(blog, req.user!)) {
        throw new ApiError('Insufficient privileges', 403)
      }

      const updated = await service.updateBlog(BigInt(value.id), value)
      res.json({ blog: updated })
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/:id/publish',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { error, value } = publishBlogSchema.validate({ id: req.params.id })
      if (error) {
        return res.status(400).json({ message: error.message })
      }

      const service = getService()
      const blog = await service.getBlogById(BigInt(value.id))

      if (!blog) {
        return res.status(404).json({ error: 'Blog not found' })
      }

      if (!canEditBlog(blog, req.user!)) {
        throw new ApiError('Insufficient privileges', 403)
      }

      const published = await service.publishBlog(BigInt(value.id))
      res.json({ blog: published })
    } catch (err) {
      next(err)
    }
  },
)

router.delete(
  '/:id',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { error, value } = deleteBlogSchema.validate({ id: req.params.id })
      if (error) {
        return res.status(400).json({ message: error.message })
      }

      const service = getService()
      const blog = await service.getBlogById(BigInt(value.id))

      if (!blog) {
        return res.status(404).json({ error: 'Blog not found' })
      }

      if (!canEditBlog(blog, req.user!)) {
        throw new ApiError('Insufficient privileges', 403)
      }

      const deleted = await service.deleteBlog(BigInt(value.id))

      if (!deleted) {
        throw new ApiError('Failed to delete blog', 500)
      }

      res.json({ success: true })
    } catch (err) {
      next(err)
    }
  },
)

export default router
