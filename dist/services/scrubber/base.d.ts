export default class BaseScrubber {
    dropFields<T>(value: T, fields: Array<keyof T>): T;
    valueScrubber(value: unknown): unknown;
    objectScrubber<T>(obj: T, safeFields: string[]): T;
}
//# sourceMappingURL=base.d.ts.map