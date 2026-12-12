export const idTransform = {
    virtuals: true,
    transform(_doc, ret) {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.__v;
        return ret;
    },
};
export const defaultSchemaOptions = {
    toJSON: idTransform,
    toObject: { virtuals: true },
};
export function applyIdTransform(schema) {
    schema.set('toJSON', idTransform);
    schema.set('toObject', { virtuals: true });
}
//# sourceMappingURL=schemaOptions.js.map