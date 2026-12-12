import _ from 'lodash';
import { normalizeEmail, normalizePhoneNumber } from '../lib/utils.js';
import { ApiError, ApiWarning } from '../lib/errors.js';
export default class AdminService {
    boss;
    repliersAgents;
    constructor(boss, repliersAgents) {
        this.boss = boss;
        this.repliersAgents = repliersAgents;
    }
    async getAgents(params) {
        const bossUsers = await this.boss.getUsers({
            ...params
        });
        const repliersAgents = await this.repliersAgents.filter({
            status: true
        });
        const agents = [];
        for (const user of bossUsers.users) {
            const agent = repliersAgents.agents.filter((agent) => (agent.email.toLowerCase() === user.email.toLowerCase() ||
                agent.phone === user.phone) &&
                agent.email !== null &&
                agent.phone !== null);
            if (agent) {
                agents.push({
                    ...user,
                    repliers: agent
                });
            }
            else {
                agents.push({
                    ...user,
                    repliers: []
                });
            }
        }
        const response = {
            ..._.pick(bossUsers._metadata, ['offset', 'limit', 'total']),
            agents
        };
        return response;
    }
    async createAgentsBatch(params) {
        const resultArray = [];
        for (const agent of params) {
            const normPhone = normalizePhoneNumber(agent.phone);
            const normEmail = normalizeEmail(agent.email);
            if (!normPhone || !normEmail) {
                resultArray.push('Phone or email is missing');
                continue;
            }
            const extAgent = {
                ...agent,
                phone: normPhone,
                email: normEmail,
                data: {
                    ...agent?.data,
                    lastSyncOn: new Date().toISOString()
                }
            };
            try {
                const resp = await this.repliersAgents.create(extAgent);
                resultArray.push(resp);
            }
            catch (error) {
                resultArray.push(this.stringifyError(error));
            }
        }
        return resultArray;
    }
    stringifyError(error) {
        let status = 'UNKNOWN ERROR';
        if (error instanceof ApiError) {
            status = JSON.stringify({
                error: error.message,
                info: error.opts
            });
        }
        else if (error instanceof Error || error instanceof ApiWarning) {
            status = JSON.stringify({
                error: error.message
            });
        }
        return status;
    }
    async updateAgent(params) {
        const extParams = {
            ...params,
            phone: normalizePhoneNumber(params.phone),
            data: {
                ...params?.data,
                lastSyncOn: new Date().toISOString()
            }
        };
        return this.repliersAgents.update(extParams);
    }
}
//# sourceMappingURL=admin.js.map