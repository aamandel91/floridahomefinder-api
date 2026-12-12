import type { AppConfig } from '../../config.js';
import { XFFProvider } from '../../lib/xffprovider.js';
export type ApiMethod = 'POST' | 'GET' | 'PATCH' | 'DELETE';
export interface ApiRequest extends Record<string, unknown> {
}
export interface ApiResponse extends Record<string, unknown> {
}
export interface ApiBody extends Record<string, unknown> {
}
export default class RepliersBase {
    private config;
    private xff;
    private throttledRequest;
    private queueDepth;
    constructor(config: AppConfig, xff: XFFProvider);
    createAxios(key: string): {
        axiosInstance: import("axios").AxiosInstance;
        throttler: <F extends import("p-throttle").AnyFunction>(function_: F) => import("p-throttle").ThrottledFunction<F>;
    };
    switchKey(key: string): void;
    /**
     * Reserve a queue slot (increments queueDepth). Waits up to MAX_QUEUE_WAIT_MS
     * when saturated; throws 429 if still full. Caller must decrement in finally.
     */
    private acquireQueueSlot;
    protected request<Response>(method: ApiMethod, url: string, query?: ApiRequest, body?: ApiBody): Promise<Response>;
}
//# sourceMappingURL=base.d.ts.map