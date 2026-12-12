import { ApiError } from '../lib/errors.js';
import { deleteFromCloudinary } from '../utils/cloudinary.js';
export class ContentPagesService {
    pagesRepo;
    constructor(pagesRepo) {
        this.pagesRepo = pagesRepo;
    }
    /**
     * Create a new page
     */
    async createPage(orgId, input) {
        // Validate title
        if (!input.title) {
            throw new ApiError('Title is required', { status: 400 });
        }
        // Check for duplicate slug
        if (input.slug) {
            const existing = await this.pagesRepo.getPageBySlug(orgId, input.slug);
            if (existing) {
                throw new ApiError('A page with this slug already exists', {
                    status: 409
                });
            }
        }
        return this.pagesRepo.createPage(orgId, input);
    }
    /**
     * Update a page
     */
    async updatePage(orgId, id, input) {
        const existing = await this.pagesRepo.getPageById(orgId, id);
        if (!existing) {
            throw new ApiError('Page not found', { status: 404 });
        }
        // Check for slug conflicts
        if (input.slug && input.slug !== existing.slug) {
            const conflict = await this.pagesRepo.getPageBySlug(orgId, input.slug);
            if (conflict) {
                throw new ApiError('A page with this slug already exists', {
                    status: 409
                });
            }
        }
        return this.pagesRepo.updatePage(orgId, id, input);
    }
    /**
     * Get page by ID
     */
    async getPageById(orgId, id) {
        return this.pagesRepo.getPageById(orgId, id);
    }
    /**
     * Get page by slug
     */
    async getPageBySlug(orgId, slug) {
        return this.pagesRepo.getPageBySlug(orgId, slug);
    }
    /**
     * Get pages with filtering
     */
    async getPages(orgId, filters = {}) {
        return this.pagesRepo.getPages(orgId, filters);
    }
    /**
     * Delete a page
     */
    async deletePage(orgId, id) {
        const page = await this.pagesRepo.getPageById(orgId, id);
        if (!page) {
            throw new ApiError('Page not found', { status: 404 });
        }
        // Delete featured image from Cloudinary if exists
        if (page.featured_image_cloudinary_id) {
            try {
                await deleteFromCloudinary(page.featured_image_cloudinary_id);
            }
            catch (error) {
                console.error('Error deleting image from Cloudinary:', error);
                // Continue with page deletion even if image deletion fails
            }
        }
        return this.pagesRepo.deletePage(orgId, id);
    }
    /**
     * Publish a page
     */
    async publishPage(orgId, id) {
        const page = await this.pagesRepo.getPageById(orgId, id);
        if (!page) {
            throw new ApiError('Page not found', { status: 404 });
        }
        return this.pagesRepo.publishPage(orgId, id);
    }
    /**
     * Get minimal published-page rows for sitemap generation.
     */
    async getSitemapPages(orgId) {
        return this.pagesRepo.getSitemapPages(orgId);
    }
    /**
     * Get templates
     */
    async getTemplates(orgId) {
        return this.pagesRepo.getTemplates(orgId);
    }
    /**
     * Duplicate from template
     */
    async duplicateFromTemplate(orgId, templateId, newTitle) {
        const template = await this.pagesRepo.getPageById(orgId, templateId);
        if (!template) {
            throw new ApiError('Template not found', { status: 404 });
        }
        if (!template.is_template) {
            throw new ApiError('Page is not a template', { status: 400 });
        }
        return this.pagesRepo.duplicateFromTemplate(orgId, templateId, newTitle);
    }
}
//# sourceMappingURL=contentPages.js.map