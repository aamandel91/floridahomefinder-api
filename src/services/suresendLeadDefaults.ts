/** Tags that qualify a contact for the standard website buyer automation/drip. */
export const BUYER_DRIP_TRIGGER_TAGS = new Set([
  'website_lead',
  'Website Prequalification Requested',
  'contact_form',
])

export type PersonLeadRoutingState = {
  stage?: string
  assignedUserId?: string
}

export function readPersonLeadRoutingState(
  raw: Record<string, unknown> | undefined,
): PersonLeadRoutingState {
  if (!raw) return {}
  const stageRaw = raw.stage
  const stage =
    typeof stageRaw === 'string' && stageRaw.trim()
      ? stageRaw.trim()
      : stageRaw &&
          typeof stageRaw === 'object' &&
          typeof (stageRaw as { name?: unknown }).name === 'string' &&
          (stageRaw as { name: string }).name.trim()
        ? (stageRaw as { name: string }).name.trim()
        : undefined

  const assignedRaw = raw.assignedUserId
  const assignedUserId =
    assignedRaw != null && String(assignedRaw).trim()
      ? String(assignedRaw).trim()
      : undefined

  return { stage, assignedUserId }
}

/**
 * Fill default stage and assignee without overwriting explicit input or existing CRM values.
 */
export function mergeLeadRoutingFields(opts: {
  isNew: boolean
  inputAssignedUserId?: string
  existing?: PersonLeadRoutingState
  defaultStage: string
  defaultAssignedUserId?: string
}): { assignedUserId?: string; stage?: string } {
  const out: { assignedUserId?: string; stage?: string } = {}
  const explicitAssign = opts.inputAssignedUserId?.trim()
  if (explicitAssign) {
    out.assignedUserId = explicitAssign
  } else if (opts.isNew || !opts.existing?.assignedUserId?.trim()) {
    const fallback = opts.defaultAssignedUserId?.trim()
    if (fallback) out.assignedUserId = fallback
  }

  const defaultStage = opts.defaultStage.trim()
  if (defaultStage && (opts.isNew || !opts.existing?.stage?.trim())) {
    out.stage = defaultStage
  }

  return out
}

export function shouldEnrollBuyerAutomation(
  tags: string[],
  automationId: string,
): boolean {
  if (!automationId.trim()) return false
  return tags.some((tag) => BUYER_DRIP_TRIGGER_TAGS.has(tag))
}
export type OpenHouseRouting = {
  /** Assign the contact to this user (the host). */
  assignTo?: string
  /** The contact stays with this agent, who is not the host. */
  keptAgentId?: string
  /** The contact came out of the Do Not Contact pond (they consented again). */
  fromDncPond?: boolean
}

/**
 * Who gets an open house sign-in (Andy 2026-12-17): a new contact, or one in a
 * pond (the Do Not Contact pond too: signing the sheet is their consent again)
 * or with no agent, goes to the host. A contact another agent already has
 * stays with that agent (the caller notes, @mentions and texts them).
 */
export function openHouseRouting(opts: {
  hostUserId: string
  isNew: boolean
  assignedUserId?: string
  pondId?: string
  inDncPond?: boolean
}): OpenHouseRouting {
  const host = opts.hostUserId.trim()
  if (opts.isNew) return { assignTo: host }
  if (opts.pondId && opts.inDncPond) return { assignTo: host, fromDncPond: true }
  const current = opts.assignedUserId?.trim()
  if (opts.pondId || !current) return { assignTo: host }
  if (current === host) return {}
  return { keptAgentId: current }
}
