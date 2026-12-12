import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import { type SearchAreaConfig } from '../types/searchArea.js';
export interface AdminSetting {
    id: string;
    key: string;
    value: any;
    description?: string;
    updatedBy?: string;
    createdAt: Date;
    updatedAt: Date;
}
export interface PpcRegistrationSettings {
    enabled: boolean;
    sources: string[];
    viewThreshold: number;
}
export interface OrganicRegistrationSettings {
    enabled: boolean;
    viewThreshold: number;
}
export default class AdminSettingsService {
    private logger;
    private config;
    constructor(logger: Logger, config: AppConfig);
    getSetting(key: string): Promise<AdminSetting | null>;
    updateSetting(key: string, value: any, updatedBy?: string): Promise<AdminSetting | null>;
    createSetting(key: string, value: any, description?: string, updatedBy?: string): Promise<AdminSetting | null>;
    getPpcRegistrationSettings(): Promise<PpcRegistrationSettings>;
    getOrganicRegistrationSettings(): Promise<OrganicRegistrationSettings>;
    getAllSettings(): Promise<AdminSetting[]>;
    private getDefaultSetting;
    updatePpcRegistrationSettings(settings: PpcRegistrationSettings, updatedBy?: string): Promise<PpcRegistrationSettings>;
    updateOrganicRegistrationSettings(settings: OrganicRegistrationSettings, updatedBy?: string): Promise<OrganicRegistrationSettings>;
    getSearchAreaConfig(): Promise<SearchAreaConfig>;
    updateSearchAreaConfig(partial: Partial<SearchAreaConfig>, updatedBy?: string): Promise<SearchAreaConfig>;
    private mapRecord;
}
//# sourceMappingURL=adminSettings.d.ts.map