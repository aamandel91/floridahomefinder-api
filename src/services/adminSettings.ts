import type { Logger } from 'pino'
import type { AppConfig } from '../config.js'
import _debug from 'debug'
import { AdminSettingModel } from '../models/AdminSetting.js'
import {
  DEFAULT_SEARCH_AREA,
  SEARCH_AREA_KEY,
  type SearchAreaConfig,
} from '../types/searchArea.js'
import { computeBoundsFromAreas } from '../lib/searchAreaBounds.js'

const debug = _debug('repliers:services:adminSettings')

export interface AdminSetting {
  id: string
  key: string
  value: any
  description?: string
  updatedBy?: string
  createdAt: Date
  updatedAt: Date
}

export interface PpcRegistrationSettings {
  enabled: boolean
  sources: string[]
  viewThreshold: number
}

export interface OrganicRegistrationSettings {
  enabled: boolean
  viewThreshold: number
}

export default class AdminSettingsService {
  constructor(
    private logger: Logger,
    private config: AppConfig,
  ) {}

  async getSetting(key: string): Promise<AdminSetting | null> {
    try {
      if (this.config.app.disable_persistence) {
        return this.getDefaultSetting(key)
      }
      const record = await AdminSettingModel.findOne({ key }).lean()
      return record ? this.mapRecord(record) : this.getDefaultSetting(key)
    } catch (err) {
      this.logger.error({ err, key }, 'Failed to get setting')
      return this.getDefaultSetting(key)
    }
  }

  async updateSetting(
    key: string,
    value: any,
    updatedBy?: string,
  ): Promise<AdminSetting | null> {
    if (this.config.app.disable_persistence) {
      debug('Persistence disabled, skipping setting update')
      return null
    }
    try {
      const record = await AdminSettingModel.findOneAndUpdate(
        { key },
        { value, updatedBy },
        { returnDocument: 'after', upsert: true },
      ).lean()
      return record ? this.mapRecord(record) : null
    } catch (err) {
      // Log without `value` to avoid flooding logs with base64 image data
      this.logger.error({ err, key }, 'Failed to update setting — MongoDB write error')
      throw err
    }
  }

  async createSetting(
    key: string,
    value: any,
    description?: string,
    updatedBy?: string,
  ): Promise<AdminSetting | null> {
    try {
      if (this.config.app.disable_persistence) {
        return null
      }
      const record = await AdminSettingModel.create({
        key,
        value,
        description,
        updatedBy,
      })
      return this.mapRecord(record.toObject())
    } catch (err) {
      this.logger.error({ err, key, value }, 'Failed to create setting')
      return null
    }
  }

  async getPpcRegistrationSettings(): Promise<PpcRegistrationSettings> {
    const setting = await this.getSetting('ppc_registration_required')
    return (
      setting?.value || {
        enabled: true,
        sources: ['ppc', 'cpc', 'paid'],
        viewThreshold: 1,
      }
    )
  }

  async getOrganicRegistrationSettings(): Promise<OrganicRegistrationSettings> {
    const setting = await this.getSetting('organic_registration_required')
    return (
      setting?.value || {
        enabled: true,
        viewThreshold: 4,
      }
    )
  }

  async getAllSettings(): Promise<AdminSetting[]> {
    try {
      if (this.config.app.disable_persistence) {
        return []
      }
      const records = await AdminSettingModel.find().lean()
      return records.map((r) => this.mapRecord(r))
    } catch (err) {
      this.logger.error({ err }, 'Failed to get all settings')
      return []
    }
  }

  private getDefaultSetting(key: string): AdminSetting | null {
    if (key === 'ppc_registration_required') {
      return {
        id: 'default',
        key,
        value: { enabled: true, sources: ['ppc', 'cpc', 'paid'], viewThreshold: 1 },
        createdAt: new Date(),
        updatedAt: new Date(),
      }
    }
    if (key === 'organic_registration_required') {
      return {
        id: 'default',
        key,
        value: { enabled: true, viewThreshold: 4 },
        createdAt: new Date(),
        updatedAt: new Date(),
      }
    }
    return null
  }

  async updatePpcRegistrationSettings(
    settings: PpcRegistrationSettings,
    updatedBy?: string,
  ): Promise<PpcRegistrationSettings> {
    await this.updateSetting('ppc_registration_required', settings, updatedBy)
    return settings
  }

  async updateOrganicRegistrationSettings(
    settings: OrganicRegistrationSettings,
    updatedBy?: string,
  ): Promise<OrganicRegistrationSettings> {
    await this.updateSetting('organic_registration_optional', settings, updatedBy)
    return settings
  }

  async getSearchAreaConfig(): Promise<SearchAreaConfig> {
    const setting = await this.getSetting(SEARCH_AREA_KEY)
    if (!setting?.value) return DEFAULT_SEARCH_AREA
    return { ...DEFAULT_SEARCH_AREA, ...(setting.value as SearchAreaConfig) }
  }

  async updateSearchAreaConfig(
    partial: Partial<SearchAreaConfig>,
    updatedBy?: string,
  ): Promise<SearchAreaConfig> {
    const selectedCounties = Array.isArray(partial.selectedCounties)
      ? partial.selectedCounties
      : []
    const selectedCities = Array.isArray(partial.selectedCities)
      ? partial.selectedCities
      : []

    // Derive bounds from the include polygon when one is provided, otherwise
    // fall back to geocoding counties/cities via Google Maps.
    let bounds = DEFAULT_SEARCH_AREA.bounds
    if (partial.includePolygon?.length) {
      const allCoords = partial.includePolygon.flat()
      if (allCoords.length) {
        const lngs = allCoords.map(([lng]) => lng)
        const lats = allCoords.map(([, lat]) => lat)
        bounds = {
          minLng: Math.min(...lngs),
          maxLng: Math.max(...lngs),
          minLat: Math.min(...lats),
          maxLat: Math.max(...lats),
        }
      }
    } else if (selectedCounties.length > 0 || selectedCities.length > 0) {
      bounds = await computeBoundsFromAreas(selectedCounties, selectedCities)
    }

    const config: SearchAreaConfig = {
      zones: [],
      bounds,
      selectedCounties,
      selectedCities,
      includePolygon: partial.includePolygon ?? null,
      excludePolygon: partial.excludePolygon ?? null,
    }

    await this.updateSetting(SEARCH_AREA_KEY, config, updatedBy)
    return config
  }

  private mapRecord(record: {
    _id: unknown
    key: string
    value: unknown
    description?: string
    updatedBy?: string
    createdAt?: Date
    updatedAt?: Date
  }): AdminSetting {
    let value = record.value
    if (typeof value === 'string') {
      // Most settings are saved as JSON text; a plain string is returned as it is.
      try {
        value = JSON.parse(value)
      } catch {
        /* plain string */
      }
    }
    return {
      id: String(record._id),
      key: record.key,
      value,
      description: record.description,
      updatedBy: record.updatedBy,
      createdAt: record.createdAt || new Date(),
      updatedAt: record.updatedAt || new Date(),
    }
  }
}
