import _debug from 'debug';
import Keyv from 'keyv';
import KeyvMongo from '@keyv/mongo';
import dayjs from 'dayjs';
const debug = _debug('repliers:lib:decorators/cached');
// Use MongoDB-backed Keyv when MONGODB_URI is set so the cache survives
// server restarts and scales across multiple backend instances.
// Falls back to in-memory if the URI is not available (local dev without DB).
class CacheFactory {
    static createCache(namespace) {
        const uri = process.env['MONGODB_URI'];
        if (uri) {
            const store = new KeyvMongo(uri, { collection: 'api_cache' });
            return new Keyv({ store, namespace });
        }
        return new Keyv({ namespace });
    }
}
export default (namespace, ttl_ms) => {
    const cache = CacheFactory.createCache(namespace);
    return (_target, method, propertyDescriptor) => {
        return {
            get() {
                const wrapperFn = async (...args) => {
                    const key = namespace + JSON.stringify(args);
                    const cached = await cache.get(key);
                    if (cached) {
                        return {
                            result: cached.data,
                            expires: ttl_ms / 1000 - dayjs().diff(dayjs.unix(cached.created), 's')
                        };
                    }
                    const result = await propertyDescriptor.value.apply(this, args);
                    debug('NS: %s, ttl: %s', namespace, ttl_ms);
                    cache.set(key, {
                        data: result,
                        created: dayjs().unix()
                    }, ttl_ms);
                    return {
                        result,
                        expires: ttl_ms / 1000
                    };
                };
                Object.defineProperty(this, method, {
                    value: wrapperFn,
                    configurable: true,
                    writable: false
                });
                return wrapperFn;
            }
        };
    };
};
//# sourceMappingURL=cached.js.map