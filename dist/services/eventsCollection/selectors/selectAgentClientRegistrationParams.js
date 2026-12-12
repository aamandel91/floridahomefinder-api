import _debug from 'debug';
import { agentsCreateClientSchema } from '../../../validate/agent.js';
import BaseEventCollectionSelector from './baseEventCollectionSelector.js';
import { secureFubAvmLink } from '../../../lib/utils.js';
const debug = _debug('repliers:services:SelectAgentClientRegistrationParams');
export default class SelectAgentClientRegistrationParams extends BaseEventCollectionSelector {
    select = async (ctx) => {
        const { error, value } = agentsCreateClientSchema.validate({
            ...ctx.request.body,
            status: true,
            agentId: ctx.state['user'].sub
        });
        if (error) {
            debug('[SelectAgentClientRegistrationParams] error %O', error);
            return null;
        }
        const defaults = await this.getDefaults(ctx);
        const agentProps = await this.getAgent(value.agentId);
        return {
            ...defaults,
            person: {
                ...this.envSpecificPersonFields(ctx),
                firstName: value.fname,
                lastName: value.lname,
                emails: [
                    {
                        value: value.email,
                        type: 'main'
                    }
                ],
                phones: [
                    {
                        value: value.phone,
                        type: 'main'
                    }
                ],
                tags: ['Registration'],
                ...agentProps
            },
            type: 'Registration',
            status: true
        };
    };
    envSpecificPersonFields(ctx) {
        const defaultFields = {
            customAuthType: 'Agent'
        };
        if (!this.config.boss.custom_AVM_field) {
            return defaultFields;
        }
        const fieldName = this.config.boss.custom_AVM_field;
        const clientId = ctx['body'].clientId;
        return {
            ...defaultFields,
            [fieldName]: clientId
                ? secureFubAvmLink(this.config.eventsCollection.clientUrl, clientId.toString(), this.config.auth.agents_signature_salt)
                : undefined
        };
    }
}
//# sourceMappingURL=selectAgentClientRegistrationParams.js.map