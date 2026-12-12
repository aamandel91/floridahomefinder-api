import { BlogRepository } from '../repository/blogs.js';
import type { Blog, CreateBlogInput, BlogFilters, AISuggestions } from '../types/blog.js';
import { type AutoTagResult } from './blogAutoTagService.js';
export declare class BlogService {
    private blogRepo;
    private anthropic;
    private autoTagService;
    constructor(blogRepo: BlogRepository);
    /**
     * Create a new blog post and kick off async AI auto-tagging.
     * Auto-tagging runs in the background — never blocks the response, never
     * throws back into the caller.
     */
    createBlog(input: CreateBlogInput): Promise<Blog>;
    /**
     * Update a blog post and kick off async AI auto-tagging if title or content
     * changed materially.
     */
    updateBlog(id: bigint, input: Partial<CreateBlogInput>): Promise<Blog>;
    /**
     * Trigger AI tagging for an existing blog and return the structured result.
     * Synchronous wrt the caller — used by the manual re-run endpoint and the
     * backfill script.
     */
    runAutoTag(blog: Blog): Promise<AutoTagResult>;
    /** Background-safe wrapper: never throws. */
    private runAutoTagAsync;
    /**
     * Apply admin-accepted/rejected suggestion decisions.
     * Accepted tags merge into blogs.tags. Rejected tags are stored so the
     * next AI run won't re-propose them.
     */
    applyAutoTagDecisions(id: bigint, decisions: {
        accepted: string[];
        rejected: string[];
    }): Promise<Blog | null>;
    /**
     * Get blog by ID
     */
    getBlogById(id: bigint): Promise<Blog | null>;
    /**
     * Get blog by slug
     */
    getBlogBySlug(slug: string): Promise<Blog | null>;
    /**
     * Get blogs with filtering
     */
    getBlogs(filters?: BlogFilters): Promise<{
        blogs: Blog[];
        total: number;
    }>;
    /**
     * Delete a blog post
     */
    deleteBlog(id: bigint): Promise<boolean>;
    /**
     * Generate AI suggestions for meta title, description, keywords, and tags
     */
    generateAISuggestions(title: string, description: string, content: string): Promise<AISuggestions>;
    /**
     * Extract potential tags from blog content
     */
    private extractTagsFromText;
    /**
     * Extract keywords from content using simple heuristics
     */
    private extractKeywordsFromText;
    /**
     * Publish a blog post
     */
    publishBlog(id: bigint): Promise<Blog>;
    /**
     * Get featured blogs (published)
     */
    getFeaturedBlogs(limit?: number): Promise<Blog[]>;
    /**
     * Get related blogs by tags
     */
    getRelatedBlogs(blogId: bigint, limit?: number): Promise<Blog[]>;
    /**
     * Get all tags
     */
    getTags(limit?: number): Promise<import("../types/blog.js").BlogTag[]>;
    /**
     * Get all categories
     */
    getCategories(): Promise<import("../types/blog.js").BlogCategory[]>;
    /**
     * Get blogs by tag
     */
    getBlogsByTag(tag: string, limit?: number, offset?: number): Promise<{
        blogs: Blog[];
        total: number;
    }>;
    /**
     * Search blogs
     */
    searchBlogs(query: string, limit?: number, offset?: number): Promise<{
        blogs: Blog[];
        total: number;
    }>;
}
//# sourceMappingURL=blogs.d.ts.map