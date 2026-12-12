import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { SEO_PAGE_TYPES, SEO_META_TOKENS, type SeoPageType } from '../../types/seoMetaTemplates.js'
import type { McpContext } from '../context.js'
import { jsonResult, assertWrite, type McpAuth } from './helpers.js'

export function registerSeoTools(server: McpServer, ctx: McpContext, auth: McpAuth): void {
  const { seoTemplates } = ctx
  const pageTypeSchema = z
    .enum(SEO_PAGE_TYPES as [SeoPageType, ...SeoPageType[]])
    .describe('Page family the template applies to')

  server.registerTool(
    'list_seo_meta_templates',
    {
      title: 'List SEO meta templates',
      description:
        'Lists the title/description templates used to generate <title> and meta description ' +
        'for programmatic SEO pages (city, city_subtype, neighborhood, zipcode, property_type, ' +
        'schools, popular_search). Available tokens: ' + SEO_META_TOKENS.map((t) => `{${t}}`).join(', '),
    },
    async () => jsonResult({ templates: await seoTemplates.getAll() }),
  )

  server.registerTool(
    'upsert_seo_meta_template',
    {
      title: 'Create or update an SEO meta template',
      description:
        'Sets the title/description template for a page type. Tokens like {CITY}, {COUNT}, ' +
        '{BRAND}, {YEAR} are substituted at render time. Available tokens: ' +
        SEO_META_TOKENS.map((t) => `{${t}}`).join(', '),
      inputSchema: {
        pageType: pageTypeSchema,
        titleTemplate: z.string().min(1).max(500),
        descriptionTemplate: z.string().min(1).max(2000),
        enabled: z.boolean().optional(),
      },
    },
    async ({ pageType, titleTemplate, descriptionTemplate, enabled }) => {
      assertWrite(auth)
      const template = await seoTemplates.upsert(
        pageType,
        { titleTemplate, descriptionTemplate, enabled },
        undefined,
      )
      return jsonResult({ template })
    },
  )

  server.registerTool(
    'reset_seo_meta_template',
    {
      title: 'Reset SEO meta template to default',
      description: 'Restores the built-in default template for a page type.',
      inputSchema: { pageType: pageTypeSchema },
    },
    async ({ pageType }) => {
      assertWrite(auth)
      return jsonResult({ template: await seoTemplates.resetToDefault(pageType) })
    },
  )

  server.registerTool(
    'preview_seo_meta_template',
    {
      title: 'Preview an SEO meta template',
      description:
        'Renders a template against a live sample context (real city/listing data). When ' +
        'titleTemplate/descriptionTemplate are omitted, the currently stored template is used.',
      inputSchema: {
        pageType: pageTypeSchema,
        titleTemplate: z.string().max(500).optional(),
        descriptionTemplate: z.string().max(2000).optional(),
      },
    },
    async ({ pageType, titleTemplate, descriptionTemplate }) => {
      if (titleTemplate === undefined && descriptionTemplate === undefined) {
        return jsonResult({ preview: await seoTemplates.preview(pageType) })
      }
      const context = await seoTemplates.getSampleContextForPageType(pageType)
      return jsonResult({
        preview: {
          title: seoTemplates.resolveTemplate(titleTemplate ?? '', context),
          description: seoTemplates.resolveTemplate(descriptionTemplate ?? '', context),
          context,
        },
      })
    },
  )
}
