import type { Schema } from 'mongoose';
export declare const idTransform: {
    readonly virtuals: true;
    readonly transform: (_doc: unknown, ret: Record<string, unknown>) => Record<string, unknown>;
};
export declare const defaultSchemaOptions: {
    readonly toJSON: {
        readonly virtuals: true;
        readonly transform: (_doc: unknown, ret: Record<string, unknown>) => Record<string, unknown>;
    };
    readonly toObject: {
        readonly virtuals: true;
    };
};
export declare function applyIdTransform(schema: Schema): void;
//# sourceMappingURL=schemaOptions.d.ts.map