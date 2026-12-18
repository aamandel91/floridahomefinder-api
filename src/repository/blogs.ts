import { BlogModel } from '../models/Blog.js'
import { BlogTagModel } from '../models/BlogTag.js'
import { BlogCategoryModel } from '../models/BlogCategory.js'
import { ApiError } from '../lib/errors.js'
import type {
  Blog,
  BlogSuggestedTags,
  CreateBlogInput,
  BlogFilters,
  BlogTag,
  BlogCategory,
} from '../types/blog.js'

/**
 * Blog ids are Mongo ObjectIds. BigInt() rejects that hex, and JSON.stringify
 * throws on a bigint, so the public blog list 500s as soon as a post exists.
 */
function blogDocumentId(id: unknown): bigint {
  const raw = String(id ?? '')
  if (/^\d+$/.test(raw)) return BigInt(raw)
  const tail = Number.parseInt(raw.slice(-8), 16)
  return BigInt(Number.isFinite(tail) ? tail : 0)
}

const bigIntProto = BigInt.prototype as unknown as { toJSON?: () => number | string }
if (!bigIntProto.toJSON) {
  Object.defineProperty(BigInt.prototype, 'toJSON', {
    configurable: true,
    value(this: bigint) {
      return this <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(this) : this.toString()
    },
  })
}

/**
 * Blog ids sent to the site are the last 8 hex digits of the Mongo _id read as a
 * number (blogDocumentId), so findById(String(id)) never matched and every
 * admin edit, publish and delete by id failed. Map the number back to its _id.
 */
async function blogObjectId(id: bigint): Promise<string | null> {
  const raw = String(id)
  if (/^[0-9a-f]{24}$/i.test(raw)) return raw
  const tail = Number(id).toString(16).padStart(8, '0')
  const doc = await BlogModel.findOne({
    $expr: { $eq: [{ $substrCP: [{ $toString: '$_id' }, 16, 8] }, tail] },
  })
    .select('_id')
    .lean()
  return doc ? String(doc._id) : null
}

export class BlogRepository {
  /**
   * A free slug: the unique index turned a second post with the same title
   * into a raw "E11000 duplicate key" save error.
   */
  async uniqueSlug(text: string, ownId?: string | null): Promise<string> {
    const base = this.generateSlug(text) || 'post'
    let slug = base
    for (let n = 2; ; n += 1) {
      const taken = await BlogModel.findOne({ slug }).select('_id').lean()
      if (!taken || (ownId && String(taken._id) === ownId)) return slug
      slug = `${base}-${n}`
    }
  }

  async createBlog(input: CreateBlogInput): Promise<Blog> {
    const slug = await this.uniqueSlug(input.slug || input.title)
    const blog = await BlogModel.create({
      slug,
      title: input.title,
      description: input.description,
      content: input.content,
      featuredImageUrl: input.featured_image_url || undefined,
      featuredImageCloudinaryId: input.featured_image_cloudinary_id || undefined,
      authorEmail: input.author_email,
      authorName: input.author_name || undefined,
      status: input.status,
      tags: input.tags || [],
      categories: input.categories || [],
      faq: input.faq || [],
      metaTitle: input.meta_title || undefined,
      metaDescription: input.meta_description || undefined,
      metaKeywords: input.meta_keywords || [],
      // A post saved straight to Published gets its date now (the list sorts by it).
      publishedAt: input.published_at || (input.status === 'published' ? new Date() : undefined),
    })
    return this.formatBlog(blog.toObject() as unknown as Record<string, unknown>)
  }

  async updateBlog(id: bigint, input: Partial<CreateBlogInput>): Promise<Blog> {
    const updateData: Record<string, unknown> = {}
    const _id = await blogObjectId(id)
    if (!_id) throw new ApiError('Blog not found', { status: 404 })

    if (input.title) updateData.title = input.title
    // An explicit slug wins, so editing a title no longer moves a post's URL.
    if (input.slug) updateData.slug = await this.uniqueSlug(input.slug, _id)
    else if (input.title) updateData.slug = await this.uniqueSlug(input.title, _id)
    if (input.author_name !== undefined) updateData.authorName = input.author_name || null
    if (input.description) updateData.description = input.description
    if (input.content) updateData.content = input.content
    if (input.featured_image_url !== undefined)
      updateData.featuredImageUrl = input.featured_image_url || null
    if (input.featured_image_cloudinary_id !== undefined)
      updateData.featuredImageCloudinaryId = input.featured_image_cloudinary_id
    if (input.status) updateData.status = input.status
    if (input.tags) updateData.tags = input.tags
    if (input.categories) updateData.categories = input.categories
    if (input.meta_title !== undefined) updateData.metaTitle = input.meta_title
    if (input.meta_description !== undefined)
      updateData.metaDescription = input.meta_description
    if (input.meta_keywords !== undefined) updateData.metaKeywords = input.meta_keywords
    if (input.published_at !== undefined) updateData.publishedAt = input.published_at

    const blog = await BlogModel.findByIdAndUpdate(_id, updateData, { returnDocument: 'after' }).lean()
    if (!blog) throw new ApiError('Blog not found', { status: 404 })

    return this.formatBlog(blog)
  }

  async getBlogById(id: bigint): Promise<Blog | null> {
    const _id = await blogObjectId(id)
    const blog = _id ? await BlogModel.findById(_id).lean() : null
    return blog ? this.formatBlog(blog) : null
  }

  async getBlogBySlug(slug: string): Promise<Blog | null> {
    const blog = await BlogModel.findOne({ slug }).lean()
    return blog ? this.formatBlog(blog) : null
  }

  async getBlogs(
    filters: BlogFilters = {},
  ): Promise<{ blogs: Blog[]; total: number }> {
    const query: Record<string, unknown> = {}

    if (filters.status) {
      query.status = filters.status
    }

    if (filters.author_email) {
      query.authorEmail = filters.author_email
    }

    if (filters.tag) {
      query.tags = filters.tag
    }

    if (filters.category) {
      query.categories = filters.category
    }

    if (filters.search) {
      // Literal match: "(" or "?" in the admin search box made the regex throw.
      const regex = new RegExp(filters.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      query.$or = [
        { title: regex },
        { description: regex },
        { content: regex },
      ]
    }

    const offset = filters.offset || 0
    const limit = filters.limit || 10

    const [blogs, total] = await Promise.all([
      BlogModel.find(query)
        .sort({ publishedAt: -1, createdAt: -1 })
        .skip(offset)
        .limit(limit)
        .lean(),
      BlogModel.countDocuments(query),
    ])

    return {
      blogs: blogs.map((b) => this.formatBlog(b)),
      total,
    }
  }

  async deleteBlog(id: bigint): Promise<boolean> {
    const _id = await blogObjectId(id)
    if (!_id) return false
    const result = await BlogModel.deleteOne({ _id })
    return result.deletedCount > 0
  }

  async upsertTag(name: string): Promise<BlogTag> {
    const slug = this.generateSlug(name)
    const tag = await BlogTagModel.findOneAndUpdate(
      { slug },
      { $setOnInsert: { name, slug, createdAt: new Date() }, $inc: { usageCount: 1 } },
      { upsert: true, returnDocument: 'after' },
    ).lean()
    return this.formatTag(tag!)
  }

  async getTags(limit: number = 50): Promise<BlogTag[]> {
    return this.countPublished('tags', limit)
  }

  async upsertCategory(name: string, description?: string): Promise<BlogCategory> {
    const slug = this.generateSlug(name)
    const category = await BlogCategoryModel.findOneAndUpdate(
      { slug },
      {
        $setOnInsert: { name, slug, description, createdAt: new Date() },
        $inc: { usageCount: 1 },
      },
      { upsert: true, returnDocument: 'after' },
    ).lean()
    return this.formatCategory(category!)
  }

  async getCategories(): Promise<BlogCategory[]> {
    const rows = await this.countPublished('categories')
    return rows.map((r) => ({ ...r, description: null }))
  }

  /**
   * Tags or categories in use on published posts, most used first. Read from
   * the posts themselves: nothing ever wrote the blog_tags / blog_categories
   * collections, so the blog page's tag and category filters were always empty.
   * `slug` is the stored value, because the blog page filters on it and posts
   * are matched by their exact tag.
   */
  private async countPublished(field: 'tags' | 'categories', limit?: number): Promise<BlogTag[]> {
    const path = '$' + field
    const rows = await BlogModel.aggregate<{ _id: string; count: number; first: Date }>([
      { $match: { status: 'published' } },
      { $unwind: path },
      { $group: { _id: path, count: { $sum: 1 }, first: { $min: '$createdAt' } } },
      { $sort: { count: -1, _id: 1 } },
      ...(limit ? [{ $limit: limit }] : []),
    ])
    return rows.map((r, i) => ({
      id: i + 1,
      name: r._id,
      slug: r._id,
      usage_count: r.count,
      created_at: new Date(r.first),
    }))
  }

  async updateAutoTagColumns(
    id: bigint,
    fields: {
      suggested_tags?: BlogSuggestedTags | null
      rejected_tags?: string[]
      auto_tagged_at?: Date | null
      tags?: string[]
      ai_suggested_tags?: boolean
    },
  ): Promise<void> {
    const updateData: Record<string, unknown> = {}

    if (fields.suggested_tags !== undefined) {
      updateData.suggestedTags = fields.suggested_tags
    }
    if (fields.rejected_tags !== undefined) {
      updateData.rejectedTags = fields.rejected_tags
    }
    if (fields.auto_tagged_at !== undefined) {
      updateData.autoTaggedAt = fields.auto_tagged_at
    }
    if (fields.tags !== undefined) {
      updateData.tags = fields.tags
    }
    if (fields.ai_suggested_tags !== undefined) {
      updateData.aiSuggestedTags = fields.ai_suggested_tags
    }

    const _id = await blogObjectId(id)
    if (_id) await BlogModel.findByIdAndUpdate(_id, updateData)
  }

  async getBlogsMissingAutoTags(limit = 500): Promise<Blog[]> {
    const rows = await BlogModel.find({ autoTaggedAt: null })
      .sort({ createdAt: 1 })
      .limit(limit)
      .lean()
    return rows.map((b) => this.formatBlog(b))
  }

  private formatBlog(lean: object): Blog {
    const blog = lean as Record<string, unknown>
    const id = blog._id ?? blog.id
    return {
      id: blogDocumentId(id),
      slug: blog.slug as string,
      title: blog.title as string,
      description: blog.description as string,
      content: blog.content as string,
      featured_image_url: (blog.featuredImageUrl as string) ?? null,
      featured_image_cloudinary_id:
        (blog.featuredImageCloudinaryId as string) ?? null,
      author_email: blog.authorEmail as string,
      author_name: (blog.authorName as string) ?? null,
      status: blog.status as Blog['status'],
      tags: (blog.tags as string[]) ?? [],
      categories: (blog.categories as string[]) ?? [],
      meta_title: (blog.metaTitle as string) ?? null,
      meta_description: (blog.metaDescription as string) ?? null,
      meta_keywords: (blog.metaKeywords as string[]) ?? [],
      ai_suggested_meta: (blog.aiSuggestedMeta as boolean) ?? false,
      ai_suggested_tags: (blog.aiSuggestedTags as boolean) ?? false,
      suggested_tags: (blog.suggestedTags as BlogSuggestedTags) ?? null,
      rejected_tags: (blog.rejectedTags as string[]) ?? [],
      auto_tagged_at: blog.autoTaggedAt ? new Date(blog.autoTaggedAt as Date) : null,
      published_at: blog.publishedAt ? new Date(blog.publishedAt as Date) : null,
      created_at: new Date(blog.createdAt as Date),
      updated_at: new Date(blog.updatedAt as Date),
      faq: ((blog.faq as { question: string; answer: string }[]) ?? []).map((f) => ({
        question: f.question,
        answer: f.answer,
      })),
    }
  }

  private formatTag(lean: object): BlogTag {
    const doc = lean as Record<string, unknown>
    const id = doc._id ?? doc.id
    return {
      id: parseInt(String(id).slice(-8), 16),
      name: doc.name as string,
      slug: doc.slug as string,
      usage_count: (doc.usageCount as number) ?? 0,
      created_at: new Date(doc.createdAt as Date),
    }
  }

  private formatCategory(lean: object): BlogCategory {
    const doc = lean as Record<string, unknown>
    const id = doc._id ?? doc.id
    return {
      id: parseInt(String(id).slice(-8), 16),
      name: doc.name as string,
      slug: doc.slug as string,
      description: (doc.description as string) ?? null,
      usage_count: (doc.usageCount as number) ?? 0,
      created_at: new Date(doc.createdAt as Date),
    }
  }

  private generateSlug(text: string): string {
    return text
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
  }
}
