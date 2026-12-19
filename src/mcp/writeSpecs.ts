import mongoose from 'mongoose'
import { AdminSettingModel } from '../models/AdminSetting.js'
import { AreaModel } from '../models/Area.js'
import { BlogModel } from '../models/Blog.js'
import { TeamMemberModel } from '../models/TeamMember.js'
import { SeoMetaTemplateModel } from '../models/SeoMetaTemplate.js'
import { ApiKeyModel } from '../models/ApiKey.js'
import { SEARCH_AREA_KEY } from '../types/searchArea.js'
import { REGISTRATION_GATE_KEY } from '../services/registrationGate.js'
import { HomeValueSubscriptionModel } from '../models/HomeValueSubscription.js'
import { SavedSearchModel } from '../models/SavedSearch.js'
import { NeighborhoodPageModel } from '../models/NeighborhoodPage.js'
import {
  NEIGHBORHOOD_PAGES_SETTINGS_KEY,
  CONDO_BUILDING_PAGES_SETTINGS_KEY,
  matchingPageIds,
} from '../services/neighborhoodPages.js'
import { createdIdFrom, oid, type SnapshotTarget, type WriteSpec } from './writes.js'

/**
 * Every MCP tool that changes data, with what it touches (for undo).
 * A tool listed here only saves a preview when called; apply_change runs it.
 * writeSpecs.guard.test.ts fails when a tool calls assertWrite but is missing.
 */

const settingTarget = (key: string): SnapshotTarget => ({
  collection: AdminSettingModel.collection.collectionName,
  filter: { key },
})

async function bySlugOrId(
  model: mongoose.Model<any>,
  ref: unknown,
): Promise<SnapshotTarget[]> {
  if (typeof ref !== 'string' || !ref) return []
  let doc: { _id: unknown } | null = null
  if (mongoose.Types.ObjectId.isValid(ref)) doc = await model.findById(ref).select({ _id: 1 }).lean<{ _id: unknown }>()
  if (!doc) doc = await model.findOne({ slug: ref.toLowerCase() }).select({ _id: 1 }).lean<{ _id: unknown }>()
  return doc ? [{ collection: model.collection.collectionName, filter: { _id: doc._id } }] : []
}

function byId(model: mongoose.Model<any>, ref: unknown): SnapshotTarget[] {
  return typeof ref === 'string' && mongoose.Types.ObjectId.isValid(ref)
    ? [{ collection: model.collection.collectionName, filter: { _id: oid(ref) } }]
    : []
}

function createdIn(model: mongoose.Model<any>, keys: string[] = []) {
  return (result: unknown): SnapshotTarget[] => {
    const id = createdIdFrom(result, keys)
    return id ? [{ collection: model.collection.collectionName, filter: { _id: oid(id) } }] : []
  }
}

const CLUB_NO_UNDO = 'clubs keep their own revisions: use list_club_revisions and restore_club_revision'
const SUBDIVISION_NO_UNDO = 'subdivision moves touch many records; reverse them with the matching subdivision tool'
const REPORT_NO_UNDO = 'reports are new shareable pages; nothing existing is changed'

export const EXISTING_WRITE_SPECS: Record<string, WriteSpec> = {
  // Settings
  admin_setting_update: { targets: async (a) => [settingTarget(String(a['key']))], summary: (a) => `Change the admin setting "${a['key']}"` },
  update_cta_settings: { targets: async () => [settingTarget('cta_settings')], summary: () => 'Replace the CTA settings' },
  update_link_settings: { targets: async () => [settingTarget('link_settings')], summary: () => 'Change the link settings' },
  set_custom_link_sections: { targets: async () => [settingTarget('custom_link_sections')], summary: () => 'Replace the custom link sections' },
  update_search_area: { targets: async () => [settingTarget(SEARCH_AREA_KEY)], summary: () => 'Change the search area' },
  update_registration_settings: { targets: async () => [settingTarget(REGISTRATION_GATE_KEY)], summary: () => 'Change the registration rules' },

  // SEO templates
  upsert_seo_meta_template: {
    targets: async (a) => [{ collection: SeoMetaTemplateModel.collection.collectionName, filter: { pageType: a['pageType'] } }],
    summary: (a) => `Set the SEO title/description template for ${a['pageType']}`,
  },
  reset_seo_meta_template: {
    targets: async (a) => [{ collection: SeoMetaTemplateModel.collection.collectionName, filter: { pageType: a['pageType'] } }],
    destructive: true,
    summary: (a) => `Reset the SEO template for ${a['pageType']} to the default`,
  },

  // Areas, blogs, team
  create_area: { created: createdIn(AreaModel), summary: (a) => `Create the area "${a['name']}"` },
  update_area: { targets: (a) => bySlugOrId(AreaModel, a['id_or_slug']), summary: (a) => `Update the area ${a['id_or_slug']}` },
  delete_area: { targets: (a) => bySlugOrId(AreaModel, a['id_or_slug']), destructive: true, summary: (a) => `Delete the area ${a['id_or_slug']}` },
  create_blog: { created: createdIn(BlogModel), summary: (a) => `Create the blog post "${a['title']}"` },
  update_blog: { targets: (a) => bySlugOrId(BlogModel, a['id_or_slug']), summary: (a) => `Update the blog post ${a['id_or_slug']}` },
  publish_blog: { targets: (a) => bySlugOrId(BlogModel, a['id_or_slug']), summary: (a) => `Publish the blog post ${a['id_or_slug']}` },
  delete_blog: { targets: (a) => bySlugOrId(BlogModel, a['id_or_slug']), destructive: true, summary: (a) => `Delete the blog post ${a['id_or_slug']}` },
  create_team_member: { created: createdIn(TeamMemberModel), summary: (a) => `Add the team member "${a['name']}"` },
  update_team_member: { targets: async (a) => byId(TeamMemberModel, a['id']), summary: (a) => `Update team member ${a['id']}` },
  delete_team_member: { targets: async (a) => byId(TeamMemberModel, a['id']), destructive: true, summary: (a) => `Delete team member ${a['id']}` },

  // Clubs (own revision history)
  create_club: { noUndo: CLUB_NO_UNDO },
  update_club: { noUndo: CLUB_NO_UNDO },
  delete_club: { noUndo: CLUB_NO_UNDO, destructive: true },
  add_club_document: { noUndo: CLUB_NO_UNDO },
  set_club_living_guide: { noUndo: CLUB_NO_UNDO },
  restore_club_revision: { noUndo: CLUB_NO_UNDO },
  bulk_update_clubs: { noUndo: CLUB_NO_UNDO },
  assign_club_subdivisions: { noUndo: CLUB_NO_UNDO },
  unassign_club_subdivisions: { noUndo: CLUB_NO_UNDO },

  // Subdivision curation
  create_subdivision_group: { noUndo: SUBDIVISION_NO_UNDO },
  update_subdivision_group: { noUndo: SUBDIVISION_NO_UNDO },
  move_subdivision_raws: { noUndo: SUBDIVISION_NO_UNDO },
  group_subdivision_raws: { noUndo: SUBDIVISION_NO_UNDO },
  set_subdivisions_hidden_by_raws: { noUndo: SUBDIVISION_NO_UNDO },
  delete_subdivision_groups: { noUndo: SUBDIVISION_NO_UNDO, destructive: true },

  // Reports
  create_cma_report: { noUndo: REPORT_NO_UNDO },
  create_market_report: { noUndo: REPORT_NO_UNDO },
  create_market_comparison: { noUndo: REPORT_NO_UNDO },

  // Keys
  create_api_key: { created: createdIn(ApiKeyModel), summary: (a) => `Create the API key "${a['name']}"` },
  revoke_api_key: {
    targets: async (a) => {
      const ref = String(a['id_or_prefix'] ?? '')
      const doc = mongoose.Types.ObjectId.isValid(ref) && /^[0-9a-f]{24}$/i.test(ref)
        ? await ApiKeyModel.findById(ref).select({ _id: 1 }).lean()
        : await ApiKeyModel.findOne({ prefix: ref }).select({ _id: 1 }).lean()
      return doc ? [{ collection: ApiKeyModel.collection.collectionName, filter: { _id: doc._id } }] : []
    },
    destructive: true,
    noUndo: 'a revoked key stays revoked (it may have leaked); make a new key with create_api_key',
    summary: (a) => `Revoke the API key ${a['id_or_prefix']}`,
  },
}

const WEBHOOKS = 'lead_webhooks'
const webhookTarget = (id: unknown): SnapshotTarget[] =>
  typeof id === 'string' && id ? [{ collection: WEBHOOKS, filter: { id } }] : []

function idsIn(model: mongoose.Model<any>, ids: unknown[]): SnapshotTarget[] {
  return ids.flatMap((id) => byId(model, id))
}

/** These pages, the masters they sit under now, and any extra pages (a new master): their counts change too. */
async function pagesWithMasters(ids: unknown, extra: unknown[] = []): Promise<SnapshotTarget[]> {
  const list = (Array.isArray(ids) ? ids : []).filter((id): id is string => typeof id === 'string' && mongoose.Types.ObjectId.isValid(id))
  const masters: unknown[] = list.length
    ? await NeighborhoodPageModel.distinct('parentId', { _id: { $in: list.map(oid) }, parentId: { $ne: null } })
    : []
  return idsIn(NeighborhoodPageModel, [...new Set([...list, ...extra.filter((x) => typeof x === 'string'), ...masters.map(String)])])
}

/** Write tools added with the MCP upgrade (2026-12-17). */
export const NEW_WRITE_SPECS: Record<string, WriteSpec> = {
  // Home value alerts
  create_home_value_alert: {
    needsLeads: true,
    external: true,
    noUndo: 'the first report email is sent on apply; stop future emails with stop_home_value_alert',
    summary: (a) => `Email ${a['email']} a home value report for ${a['address']}${a['biweekly'] === false ? ' (once)' : ', then every two weeks'}`,
  },
  stop_home_value_alert: {
    needsLeads: true,
    targets: async (a) => byId(HomeValueSubscriptionModel, a['id']),
    summary: (a) => `Stop home value alert ${a['id']} for ${a['email']}`,
  },

  // Saved searches: these also change the lead's auto-search settings and SureSend,
  // which restoring the search doc alone would not put back, so no undo.
  create_lead_saved_search: {
    needsLeads: true,
    external: true,
    noUndo: 'remove it with delete_lead_saved_search',
    summary: (a) =>
      `Create a ${a['frequency'] ?? 'daily'} saved search "${a['name'] ?? 'Saved search'}" for ${a['email']}${a['sendCurrentNow'] ? ' and email the current matches now' : ''}`,
  },
  update_lead_saved_search: {
    needsLeads: true,
    external: true,
    targets: async (a) => byId(SavedSearchModel, a['searchId']),
    noUndo: 'change it back with update_lead_saved_search (the preview shows the old settings)',
    summary: (a) => `Change saved search ${a['searchId']} for ${a['email']}`,
  },
  delete_lead_saved_search: {
    needsLeads: true,
    destructive: true,
    targets: async (a) => byId(SavedSearchModel, a['searchId']),
    noUndo: 'make it again with create_lead_saved_search (the preview shows its settings)',
    summary: (a) => `Delete saved search ${a['searchId']} for ${a['email']}`,
  },
  set_lead_auto_search: {
    needsLeads: true,
    external: true,
    noUndo: 'call set_lead_auto_search again with the opposite value',
    summary: (a) => `Turn the auto-search ${a['enabled'] ? 'on' : 'off'} for ${a['email']}`,
  },

  // Neighborhood / building pages
  update_neighborhood_page: {
    targets: async (a) => byId(NeighborhoodPageModel, a['id']),
    summary: (a) => `Change neighborhood page ${a['id']}${a['status'] ? ` (status ${a['status']})` : ''}`,
  },
  merge_neighborhood_pages: {
    destructive: true,
    // The pages, their masters, and the merged pages' sub-neighborhoods (they move to the page kept).
    targets: async (a) => {
      const ids = [a['targetId'], ...((a['sourceIds'] as unknown[]) ?? [])].filter(
        (x): x is string => typeof x === 'string' && mongoose.Types.ObjectId.isValid(x),
      )
      const subs: unknown[] = ids.length ? await NeighborhoodPageModel.distinct('_id', { parentId: { $in: ids.map(oid) } }) : []
      return pagesWithMasters([...ids, ...subs.map(String)])
    },
    summary: (a) => `Merge ${(a['sourceIds'] as unknown[])?.length ?? 0} pages into ${a['targetId']} as "${a['name']}"`,
  },
  set_neighborhood_master: {
    targets: async (a) => {
      // Checked here so the preview, not the apply, asks for it (Andy 2026-12-18: name first, then group).
      if (a['masterId'] && !a['masterName']) throw new Error("Pick the master page's final name first (masterName)")
      return pagesWithMasters(a['ids'], [a['masterId']])
    },
    summary: (a) =>
      a['masterId']
        ? `Put ${(a['ids'] as unknown[])?.length ?? 0} pages under master ${a['masterId']}, named "${a['masterName']}"`
        : `Take ${(a['ids'] as unknown[])?.length ?? 0} pages off their master`,
  },
  attach_matching_to_master: {
    targets: async (a) => {
      if (typeof a['masterId'] !== 'string') return []
      const found = await matchingPageIds(a['masterId'])
      return pagesWithMasters('ids' in found ? found.ids : [], [a['masterId']])
    },
    summary: (a) => `Put every page with master ${a['masterId']}'s match words under it`,
  },
  bulk_update_neighborhood_pages: {
    targets: async (a) => idsIn(NeighborhoodPageModel, Array.isArray(a['ids']) ? a['ids'] : []),
    summary: (a) => `${a['action']} on ${(a['ids'] as unknown[])?.length ?? 0} neighborhood pages`,
  },
  split_neighborhood_name: {
    targets: async (a) => byId(NeighborhoodPageModel, a['id']),
    created: createdIn(NeighborhoodPageModel, ['newPage']),
    summary: (a) => `Move "${a['mlsName']}" off page ${a['id']} into its own page`,
  },
  set_page_floors: {
    targets: async () => [settingTarget(NEIGHBORHOOD_PAGES_SETTINGS_KEY), settingTarget(CONDO_BUILDING_PAGES_SETTINGS_KEY)],
    summary: () => 'Change the neighborhood / building page floors',
  },

  // Lead webhooks
  create_lead_webhook: {
    needsLeads: true,
    created: (result) => webhookTarget((result as { id?: unknown } | undefined)?.id),
    summary: (a) => `Send lead events to ${a['url']}`,
  },
  update_lead_webhook: { needsLeads: true, targets: async (a) => webhookTarget(a['id']), summary: (a) => `Change lead webhook ${a['id']}` },
  rotate_lead_webhook_secret: { needsLeads: true, noUndo: 'the old secret is replaced; rotate again for another', summary: (a) => `New secret for lead webhook ${a['id']}` },
  delete_lead_webhook: { needsLeads: true, destructive: true, targets: async (a) => webhookTarget(a['id']), summary: (a) => `Delete lead webhook ${a['id']}` },
  test_lead_webhook: { needsLeads: true, external: true, noUndo: 'a test event is sent', summary: (a) => `Send a test event to lead webhook ${a['id']}` },
}

export const WRITE_SPECS: Record<string, WriteSpec> = { ...EXISTING_WRITE_SPECS, ...NEW_WRITE_SPECS }
