import { BlogModel } from '../models/Blog.js';
import { BlogTagModel } from '../models/BlogTag.js';
import { BlogCategoryModel } from '../models/BlogCategory.js';
/**
 * Blog ids are Mongo ObjectIds. BigInt() rejects that hex, and JSON.stringify
 * throws on a bigint, so the public blog list 500s as soon as a post exists.
 */
function blogDocumentId(id) {
    const raw = String(id ?? '');
    if (/^\d+$/.test(raw))
        return BigInt(raw);
    const tail = Number.parseInt(raw.slice(-8), 16);
    return BigInt(Number.isFinite(tail) ? tail : 0);
}
const bigIntProto = BigInt.prototype;
if (!bigIntProto.toJSON) {
    Object.defineProperty(BigInt.prototype, 'toJSON', {
        configurable: true,
        value() {
            return this <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(this) : this.toString();
        },
    });
}
export class BlogRepository {
    async createBlog(input) {
        const slug = this.generateSlug(input.title);
        const blog = await BlogModel.create({
            slug,
            title: input.title,
            description: input.description,
            content: input.content,
            featuredImageUrl: input.featured_image_url || undefined,
            featuredImageCloudinaryId: input.featured_image_cloudinary_id || undefined,
            authorEmail: input.author_email,
            status: input.status,
            tags: input.tags || [],
            categories: input.categories || [],
            metaTitle: input.meta_title || undefined,
            metaDescription: input.meta_description || undefined,
            metaKeywords: input.meta_keywords || [],
            publishedAt: input.published_at || undefined,
        });
        return this.formatBlog(blog.toObject());
    }
    async updateBlog(id, input) {
        const updateData = {};
        if (input.title) {
            updateData.title = input.title;
            updateData.slug = this.generateSlug(input.title);
        }
        if (input.description)
            updateData.description = input.description;
        if (input.content)
            updateData.content = input.content;
        if (input.featured_image_url !== undefined)
            updateData.featuredImageUrl = input.featured_image_url;
        if (input.featured_image_cloudinary_id !== undefined)
            updateData.featuredImageCloudinaryId = input.featured_image_cloudinary_id;
        if (input.status)
            updateData.status = input.status;
        if (input.tags)
            updateData.tags = input.tags;
        if (input.categories)
            updateData.categories = input.categories;
        if (input.meta_title !== undefined)
            updateData.metaTitle = input.meta_title;
        if (input.meta_description !== undefined)
            updateData.metaDescription = input.meta_description;
        if (input.meta_keywords !== undefined)
            updateData.metaKeywords = input.meta_keywords;
        if (input.published_at !== undefined)
            updateData.publishedAt = input.published_at;
        const blog = await BlogModel.findByIdAndUpdate(String(id), updateData, {
            new: true,
        }).lean();
        return this.formatBlog(blog);
    }
    async getBlogById(id) {
        const blog = await BlogModel.findById(String(id)).lean();
        return blog ? this.formatBlog(blog) : null;
    }
    async getBlogBySlug(slug) {
        const blog = await BlogModel.findOne({ slug }).lean();
        return blog ? this.formatBlog(blog) : null;
    }
    async getBlogs(filters = {}) {
        const query = {};
        if (filters.status) {
            query.status = filters.status;
        }
        if (filters.author_email) {
            query.authorEmail = filters.author_email;
        }
        if (filters.tag) {
            query.tags = filters.tag;
        }
        if (filters.category) {
            query.categories = filters.category;
        }
        if (filters.search) {
            const regex = new RegExp(filters.search, 'i');
            query.$or = [
                { title: regex },
                { description: regex },
                { content: regex },
            ];
        }
        const offset = filters.offset || 0;
        const limit = filters.limit || 10;
        const [blogs, total] = await Promise.all([
            BlogModel.find(query)
                .sort({ publishedAt: -1, createdAt: -1 })
                .skip(offset)
                .limit(limit)
                .lean(),
            BlogModel.countDocuments(query),
        ]);
        return {
            blogs: blogs.map((b) => this.formatBlog(b)),
            total,
        };
    }
    async deleteBlog(id) {
        const result = await BlogModel.deleteOne({ _id: String(id) });
        return result.deletedCount > 0;
    }
    async upsertTag(name) {
        const slug = this.generateSlug(name);
        const tag = await BlogTagModel.findOneAndUpdate({ slug }, { $setOnInsert: { name, slug, createdAt: new Date() }, $inc: { usageCount: 1 } }, { upsert: true, new: true }).lean();
        return this.formatTag(tag);
    }
    async getTags(limit = 50) {
        const tags = await BlogTagModel.find()
            .sort({ usageCount: -1 })
            .limit(limit)
            .lean();
        return tags.map((t) => this.formatTag(t));
    }
    async upsertCategory(name, description) {
        const slug = this.generateSlug(name);
        const category = await BlogCategoryModel.findOneAndUpdate({ slug }, {
            $setOnInsert: { name, slug, description, createdAt: new Date() },
            $inc: { usageCount: 1 },
        }, { upsert: true, new: true }).lean();
        return this.formatCategory(category);
    }
    async getCategories() {
        const categories = await BlogCategoryModel.find().sort({ name: 1 }).lean();
        return categories.map((c) => this.formatCategory(c));
    }
    async updateAutoTagColumns(id, fields) {
        const updateData = {};
        if (fields.suggested_tags !== undefined) {
            updateData.suggestedTags = fields.suggested_tags;
        }
        if (fields.rejected_tags !== undefined) {
            updateData.rejectedTags = fields.rejected_tags;
        }
        if (fields.auto_tagged_at !== undefined) {
            updateData.autoTaggedAt = fields.auto_tagged_at;
        }
        if (fields.tags !== undefined) {
            updateData.tags = fields.tags;
        }
        if (fields.ai_suggested_tags !== undefined) {
            updateData.aiSuggestedTags = fields.ai_suggested_tags;
        }
        await BlogModel.findByIdAndUpdate(String(id), updateData);
    }
    async getBlogsMissingAutoTags(limit = 500) {
        const rows = await BlogModel.find({ autoTaggedAt: null })
            .sort({ createdAt: 1 })
            .limit(limit)
            .lean();
        return rows.map((b) => this.formatBlog(b));
    }
    formatBlog(blog) {
        const id = blog._id ?? blog.id;
        return {
            id: blogDocumentId(id),
            slug: blog.slug,
            title: blog.title,
            description: blog.description,
            content: blog.content,
            featured_image_url: blog.featuredImageUrl ?? null,
            featured_image_cloudinary_id: blog.featuredImageCloudinaryId ?? null,
            author_email: blog.authorEmail,
            status: blog.status,
            tags: blog.tags ?? [],
            categories: blog.categories ?? [],
            meta_title: blog.metaTitle ?? null,
            meta_description: blog.metaDescription ?? null,
            meta_keywords: blog.metaKeywords ?? [],
            ai_suggested_meta: blog.aiSuggestedMeta ?? false,
            ai_suggested_tags: blog.aiSuggestedTags ?? false,
            suggested_tags: blog.suggestedTags ?? null,
            rejected_tags: blog.rejectedTags ?? [],
            auto_tagged_at: blog.autoTaggedAt ? new Date(blog.autoTaggedAt) : null,
            published_at: blog.publishedAt ? new Date(blog.publishedAt) : null,
            created_at: new Date(blog.createdAt),
            updated_at: new Date(blog.updatedAt),
        };
    }
    formatTag(doc) {
        const id = doc._id ?? doc.id;
        return {
            id: parseInt(String(id).slice(-8), 16),
            name: doc.name,
            slug: doc.slug,
            usage_count: doc.usageCount ?? 0,
            created_at: new Date(doc.createdAt),
        };
    }
    formatCategory(doc) {
        const id = doc._id ?? doc.id;
        return {
            id: parseInt(String(id).slice(-8), 16),
            name: doc.name,
            slug: doc.slug,
            description: doc.description ?? null,
            usage_count: doc.usageCount ?? 0,
            created_at: new Date(doc.createdAt),
        };
    }
    generateSlug(text) {
        return text
            .toLowerCase()
            .trim()
            .replace(/[^\w\s-]/g, '')
            .replace(/\s+/g, '-')
            .replace(/-+/g, '-');
    }
}
//# sourceMappingURL=blogs.js.map