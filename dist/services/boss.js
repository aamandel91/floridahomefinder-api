import axios from 'axios';
import { ApiError } from '../lib/errors.js';
export default class BossService {
    config;
    loggerGlobal;
    axios;
    isEnabled;
    constructor(config, loggerGlobal // used for contexts where no request is available
    ) {
        this.config = config;
        this.loggerGlobal = loggerGlobal;
        this.isEnabled = this.config.boss.enabled;
        this.axios = axios.create({
            baseURL: this.config.boss.base_url,
            timeout: this.config.boss.timeout_ms,
            headers: {
                'Content-Type': 'application/json',
                accept: 'application/json',
                'X-System': this.config.boss.system,
                'X-System-Key': this.config.boss.system_key
            },
            auth: {
                username: this.config.boss.username,
                password: this.config.boss.password
            }
        });
    }
    async request(method, url, params) {
        if (!this.isEnabled) {
            this.loggerGlobal.warn(`[BossService]: Boss API is disabled, skipping request ${method} ${url}`);
            return {};
        }
        let options = {
            method,
            url
        };
        if (method === 'POST' || method === 'PUT') {
            options = {
                ...options,
                data: params
            };
        }
        else {
            options = {
                ...options,
                params
            };
        }
        try {
            const axiosResponse = await this.axios.request(options);
            return axiosResponse.data;
        }
        catch (e) {
            // Log with pino's `err` key so the original axios error (and its stack)
            // reach Google Cloud Logging; ApiError below loses that context. Re-throw
            // so callers (e.g. webhook/sync flows) can still record per-job status.
            const err = e instanceof Error ? e : new Error(String(e));
            this.loggerGlobal.error({
                err,
                method,
                url,
                status: e?.response?.status
            }, '[BossService: request]: Boss API request failed');
            throw new ApiError('Boss API error', e?.response?.status, e?.response?.data);
        }
    }
    async eventsCreate(params) {
        return this.request('POST', '/events', {
            ...params
        });
    }
    async noteCreate(params) {
        return this.request('POST', '/notes', {
            ...params
        });
    }
    async getUsers(params) {
        return this.request('GET', '/users', {
            ...params
        });
    }
    async getPeople(params) {
        // defalt fields to minimize traffic, but can be owerriden
        let fields = 'id,name,firstName,lastName,emails,phones,picture,tags,assignedUserId,addresses';
        const customAVMFieldName = this.config.boss.custom_AVM_field;
        if (customAVMFieldName && 0 < customAVMFieldName?.length) {
            fields += `,${customAVMFieldName}`;
        }
        return this.request('GET', '/people', {
            fields,
            ...params
        });
    }
    async webhookCreate(params) {
        return this.request('POST', '/webhooks', {
            ...params
        });
    }
    async webhookRemove(id) {
        return this.request('DELETE', `/webhooks/${id}`, {});
    }
    async webhookList() {
        return this.request('GET', '/webhooks', {});
    }
    async peopleUpdate(id, params) {
        return this.request('PUT', `/people/${id}`, params);
    }
    static getPrimaryEmail(emails) {
        return emails.find((email) => email.status === 'Valid' && email.isPrimary === 1);
    }
    static getPrimaryPhone(phones) {
        return phones.find((phone) => phone.status === 'Valid' && phone.isPrimary === 1);
    }
    static checkTags(person, config_tags) {
        const commonTags = person.tags.filter((value) => config_tags.split(',').includes(value));
        return commonTags.length > 0;
    }
}
//# sourceMappingURL=boss.js.map