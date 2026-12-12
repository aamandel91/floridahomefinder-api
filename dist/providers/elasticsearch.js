import { Client } from '@elastic/elasticsearch';
import config from '../config.js';
let client = null;
export function getElasticsearchClient() {
    if (!client) {
        const url = config.elasticsearch.url;
        const apiKey = config.elasticsearch.apiKey;
        const options = { node: url };
        if (apiKey) {
            options.auth = { apiKey };
        }
        client = new Client(options);
    }
    return client;
}
//# sourceMappingURL=elasticsearch.js.map