import type { AppConfig } from '../config.js';
export type DeepPartial<T> = T extends object ? {
    [P in keyof T]?: DeepPartial<T[P]>;
} : T;
export default class Settings {
    private preset?;
    private settings;
    constructor(preset?: string);
    merge(config: AppConfig): AppConfig;
    private postProcess;
}
//# sourceMappingURL=settings.d.ts.map