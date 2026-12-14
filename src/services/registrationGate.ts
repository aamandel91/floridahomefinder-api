// Model, not services/instances.js: the MCP stdio server imports this file.
import { AdminSettingModel } from '../models/AdminSetting.js'

/**
 * When the site asks a visitor to register on listing pages.
 * Two groups: visitors from paid ads, and everyone else.
 *
 * mode 'forced' (Sierra "Require on All Listings"): freeViews listings are
 *   free (0 = the form shows on the first listing), then the form shows on
 *   every listing with no way to close it.
 * mode 'optional' (Sierra "Suggest Registration"): a closable prompt shows on
 *   the 2nd listing and again after freeViews listings (freeViews + 1), then
 *   never again.
 */
export const REGISTRATION_GATE_KEY = 'registration_gate'

export type GateMode = 'forced' | 'optional'
export type GateRule = { enabled: boolean; freeViews: number; mode: GateMode }
export type RegistrationGate = { organic: GateRule; ppc: GateRule }

// Andy's Sierra settings (2026-12-14): PPC "Require on All Listings / 0",
// everyone else "Suggest Registration / 3".
export const DEFAULT_REGISTRATION_GATE: RegistrationGate = {
  organic: { enabled: true, freeViews: 3, mode: 'optional' },
  ppc: { enabled: true, freeViews: 0, mode: 'forced' },
}

function normalizeRule(raw: unknown, fallback: GateRule): GateRule {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const views = Number(src['freeViews'])
  return {
    enabled: typeof src['enabled'] === 'boolean' ? (src['enabled'] as boolean) : fallback.enabled,
    freeViews: Number.isFinite(views)
      ? Math.min(50, Math.max(0, Math.round(views)))
      : fallback.freeViews,
    mode: src['mode'] === 'optional' || src['mode'] === 'forced' ? src['mode'] : fallback.mode,
  }
}

export function normalizeRegistrationGate(raw: unknown): RegistrationGate {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    organic: normalizeRule(src['organic'], DEFAULT_REGISTRATION_GATE.organic),
    ppc: normalizeRule(src['ppc'], DEFAULT_REGISTRATION_GATE.ppc),
  }
}

export async function getRegistrationGate(): Promise<RegistrationGate> {
  try {
    const record = await AdminSettingModel.findOne({ key: REGISTRATION_GATE_KEY }).lean()
    return normalizeRegistrationGate(record?.value)
  } catch {
    return DEFAULT_REGISTRATION_GATE
  }
}

export async function saveRegistrationGate(
  raw: unknown,
  updatedBy?: string,
): Promise<RegistrationGate> {
  const value = normalizeRegistrationGate(raw)
  await AdminSettingModel.findOneAndUpdate(
    { key: REGISTRATION_GATE_KEY },
    { value, updatedBy },
    { upsert: true },
  )
  return value
}
