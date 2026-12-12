import type { Blog, BlogSuggestedTags, CreateBlogInput, BlogFilters, BlogTag, BlogCategory } from '../types/blog.js';
export declare class BlogRepository {
    createBlog(input: CreateBlogInput): Promise<Blog>;
    updateBlog(id: bigint, input: Partial<CreateBlogInput>): Promise<Blog>;
    getBlogById(id: bigint): Promise<Blog | null>;
    getBlogBySlug(slug: string): Promise<Blog | null>;
    getBlogs(filters?: BlogFilters): Promise<{
        blogs: Blog[];
        total: number;
    }>;
    deleteBlog(id: bigint): Promise<boolean>;
    upsertTag(name: string): Promise<BlogTag>;
    getTags(limit?: number): Promise<BlogTag[]>;
    upsertCategory(name: string, description?: string): Promise<BlogCategory>;
    getCategories(): Promise<BlogCategory[]>;
    updateAutoTagColumns(id: bigint, fields: {
        suggested_tags?: BlogSuggestedTags | null;
        rejected_tags?: string[];
        auto_tagged_at?: Date | null;
        tags?: string[];
        ai_suggested_tags?: boolean;
    }): Promise<void>;
    getBlogsMissingAutoTags(limit?: number): Promise<Blog[]>;
    private formatBlog;
    private formatTag;
    private formatCategory;
    private generateSlug;
}
//# sourceMappingURL=blogs.d.ts.map