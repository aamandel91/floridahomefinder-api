import * as PolsinelloOverrides from './polsinello.js';
export * from './polsinello.js';
export const overrides = (version) => {
    switch (version) {
        case 'polsinello':
            return PolsinelloOverrides;
        default:
            return {};
    }
};
//# sourceMappingURL=overrides.js.map