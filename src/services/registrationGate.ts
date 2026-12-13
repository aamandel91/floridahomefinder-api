// Model, not services/instances.js: the MCP stdio server imports this file.
import { AdminSettingModel } from '../models/AdminSetting.js'

/**
 * When the site asks a visitor to register on listing pages.
 * Two groups: visitors from paid ads, and everyone else.
 *
 * freeViews: listings a visitor can open before the sign-up form shows
 *   (0 = the form shows on the first listing).
 * mode: 'forced' = no way to close the form; 'optional' = a close button.
 */
export const REGISTRATION_GATE_KEY = 'registration_gate'

export type GateMode = 'forced' | 'optional'
export type GateRule = { enabled: boolean; freeViews: number; mode: GateMode }
export type RegistrationGate = { organic: GateRule; ppc: GateRule }

// Matches what the site did before this setting existed.
export const DEFAULT_REGISTRATION_GATE: RegistrationGate = {
  organic: { enabled: true, freeViews: 4, mode: 'forced' },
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
