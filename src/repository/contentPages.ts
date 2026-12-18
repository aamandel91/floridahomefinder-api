import { ContentPageModel } from '../models/ContentPage.js'
import type {
  ContentPage,
  CreateContentPageInput,
  UpdateContentPageInput,
  ContentPageFilters,
  ContentPageContent,
} from '../types/contentPage.js'

function toObjectId(id: bigint | string): string {
  return String(id)
}

export class ContentPagesRepository {
  async createPage(
    orgId: bigint,
    input: CreateContentPageInput,
  ): Promise<ContentPage> {
    const slug = input.slug || this.generateSlug(input.title)

    const page = await ContentPageModel.create({
      orgId: toObjectId(orgId),
      title: input.title,
      slug,
      content: input.content || { modules: [], sidebar: [] },
      status: input.status || 'draft',
      featuredImageUrl: input.featured_image_url || undefined,
      featuredImageCloudinaryId: input.featured_image_cloudinary_id || undefined,
      isTemplate: input.is_template || false,
      templateName: input.template_name || undefined,
      parentPageId: input.parent_page_id
        ? toObjectId(input.parent_page_id)
        : undefined,
      category: input.category || undefined,
      metaTitle: input.meta_title || undefined,
      metaDescription: input.meta_description || undefined,
      metaKeywords: input.meta_keywords || [],
      robots: input.robots || 'index,follow',
      customCss: input.custom_css || undefined,
      customJs: input.custom_js || undefined,
    })

    return this.formatPage(page.toObject() as unknown as Record<string, unknown>)
  }

  async updatePage(
    orgId: bigint,
    id: bigint,
    input: UpdateContentPageInput,
  ): Promise<ContentPage> {
    const updateData: Record<string, unknown> = {}

    if (input.title !== undefined) {
      updateData.title = input.title
      updateData.slug = this.generateSlug(input.title)
    }
    if (input.slug !== undefined) updateData.slug = input.slug
    if (input.content !== undefined) updateData.content = input.content
    if (input.status !== undefined) updateData.status = input.status
    if (input.featured_image_url !== undefined)
      updateData.featuredImageUrl = input.featured_image_url
    if (input.featured_image_cloudinary_id !== undefined)
      updateData.featuredImageCloudinaryId = input.featured_image_cloudinary_id
    if (input.is_template !== undefined) updateData.isTemplate = input.is_template
    if (input.template_name !== undefined) updateData.templateName = input.template_name
    if (input.parent_page_id !== undefined)
      updateData.parentPageId = input.parent_page_id
        ? toObjectId(input.parent_page_id)
        : null
    if (input.category !== undefined) updateData.category = input.category
    if (input.meta_title !== undefined) updateData.metaTitle = input.meta_title
    if (input.meta_description !== undefined)
      updateData.metaDescription = input.meta_description
    if (input.meta_keywords !== undefined) updateData.metaKeywords = input.meta_keywords
    if (input.robots !== undefined) updateData.robots = input.robots
    if (input.custom_css !== undefined) updateData.customCss = input.custom_css
    if (input.custom_js !== undefined) updateData.customJs = input.custom_js
    if (input.published_at !== undefined) updateData.publishedAt = input.published_at

    const page = await ContentPageModel.findOneAndUpdate(
      { _id: toObjectId(id), orgId: toObjectId(orgId) },
      updateData,
      { returnDocument: 'after' },
    ).lean()

    return this.formatPage(page!)
  }

  async getPageById(orgId: bigint, id: bigint): Promise<ContentPage | null> {
    const page = await ContentPageModel.findOne({
      _id: toObjectId(id),
      orgId: toObjectId(orgId),
    }).lean()
    return page ? this.formatPage(page) : null
  }

  async getPageBySlug(orgId: bigint, slug: string): Promise<ContentPage | null> {
    const page = await ContentPageModel.findOne({
      slug,
      orgId: toObjectId(orgId),
    }).lean()
    return page ? this.formatPage(page) : null
  }

  async getPages(
    orgId: bigint,
    filters: ContentPageFilters = {},
  ): Promise<{ pages: ContentPage[]; total: number }> {
    const query: Record<string, unknown> = { orgId: toObjectId(orgId) }

    if (filters.status) {
      query.status = filters.status
    }

    if (filters.category) {
      query.category = filters.category
    }

    if (filters.is_template !== undefined) {
      query.isTemplate = filters.is_template
    }

    if (filters.search) {
      const regex = new RegExp(filters.search, 'i')
      query.$or = [{ title: regex }, { slug: regex }]
    }

    const limit = filters.limit || 50
    const offset = filters.offset || 0

    const [pages, total] = await Promise.all([
      ContentPageModel.find(query)
        .sort({ createdAt: -1 })
        .skip(offset)
        .limit(limit)
        .lean(),
      ContentPageModel.countDocuments(query),
    ])

    return {
      pages: pages.map((page) => this.formatPage(page)),
      total,
    }
  }

  async deletePage(orgId: bigint, id: bigint): Promise<boolean> {
    const result = await ContentPageModel.deleteOne({
      _id: toObjectId(id),
      orgId: toObjectId(orgId),
    })
    return result.deletedCount > 0
  }

  async publishPage(orgId: bigint, id: bigint): Promise<ContentPage> {
    return this.updatePage(orgId, id, {
      status: 'published',
      published_at: new Date(),
    })
  }

  async getSitemapPages(
    orgId: string,
  ): Promise<
    Array<{
      id: string
      slug: string
      updated_at: Date
      published_at: Date | null
    }>
  > {
    const rows = await ContentPageModel.find({
      orgId: toObjectId(orgId),
      status: 'published',
      isTemplate: { $ne: true },
    })
      .select('slug updatedAt publishedAt robots')
      .sort({ publishedAt: -1 })
      .limit(5000)
      .lean()

    return rows
      .filter((r) => !/noindex/i.test(r.robots ?? ''))
      .map((r) => ({
        id: String(r._id),
        slug: r.slug,
        updated_at: r.updatedAt,
        published_at: r.publishedAt ?? null,
      }))
  }

  async getTemplates(orgId: bigint): Promise<ContentPage[]> {
    const templates = await ContentPageModel.find({
      orgId: toObjectId(orgId),
      isTemplate: true,
    })
      .sort({ templateName: 1 })
      .lean()
    return templates.map((page) => this.formatPage(page))
  }

  async duplicateFromTemplate(
    orgId: bigint,
    templateId: bigint,
    newTitle: string,
  ): Promise<ContentPage> {
    const template = await this.getPageById(orgId, templateId)

    if (!template) {
      throw new Error('Template not found')
    }

    const input: CreateContentPageInput = {
      title: newTitle,
      content: template.content,
      status: 'draft',
      meta_keywords: template.meta_keywords,
      robots: template.robots,
    }
    if (template.category !== null) input.category = template.category
    return this.createPage(orgId, input)
  }

  private formatPage(lean: object): ContentPage {
    const page = lean as Record<string, unknown>
    const id = page._id ?? page.id
    return {
      id: BigInt(String(id)),
      org_id: BigInt(String(page.orgId)),
      title: page.title as string,
      slug: page.slug as string,
      content: (page.content as ContentPageContent) ?? { modules: [], sidebar: [] },
      status: page.status as string,
      featured_image_url: (page.featuredImageUrl as string) ?? null,
      featured_image_cloudinary_id:
        (page.featuredImageCloudinaryId as string) ?? null,
      is_template: page.isTemplate as boolean,
      template_name: (page.templateName as string) ?? null,
      parent_page_id: page.parentPageId
        ? BigInt(String(page.parentPageId))
        : null,
      category: (page.category as string) ?? null,
      meta_title: (page.metaTitle as string) ?? null,
      meta_description: (page.metaDescription as string) ?? null,
      meta_keywords: (page.metaKeywords as string[]) ?? [],
      robots: page.robots as string,
      custom_css: (page.customCss as string) ?? null,
      custom_js: (page.customJs as string) ?? null,
      published_at: page.publishedAt ? new Date(page.publishedAt as Date) : null,
      created_at: new Date(page.createdAt as Date),
      updated_at: new Date(page.updatedAt as Date),
    }
  }

  private generateSlug(title: string): string {
    return title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
  }
}
