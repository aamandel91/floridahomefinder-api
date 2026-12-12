export interface Cached<T> {
    expires: number;
    result: T;
}
export interface KeyvCachedItem {
    data: any;
    created: number;
}
declare const _default: (namespace: string, ttl_ms: number) => (_target: object, method: string, propertyDescriptor: PropertyDescriptor) => PropertyDescriptor;
export default _default;
//# sourceMappingURL=cached.d.ts.map