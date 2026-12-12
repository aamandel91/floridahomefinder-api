import { Router } from 'express';
import { UserRole } from '../constants.js';
import { agentsCreateClientSchema, agentsCreateEstimateSchema, agentsGetEstimateSchema, agentsSendEstimateSchema, agentsCreateMessageSchema, agentsGetMessagesSchema, agentsUpdateEstimateSchema, agentGetBossPeopleSchema, agentGetClientsSchema, agentUpdateClientSchema, agentsDeleteEstimateSchema, agentGetSingleClientsSchema, } from '../validate/agent.js';
import { agentService, estimateService, userService, bossService, baseEventCollectionSelector, } from '../services/instances.js';
const router = Router();
async function loadClientId(req, res, next) {
    try {
        const clientId = String(req.params.clientId);
        const [hasValidSignature, borrowedAgentId] = await agentService.checkSignature(clientId, req.query['s']);
        if (!hasValidSignature) {
            return res.status(403).json({ message: 'Invalid signature' });
        }
        if (borrowedAgentId) {
            req.user.sub = String(borrowedAgentId);
            return next();
        }
        const agentId = req.user.sub;
        const isOwnClient = await agentService.checkClient(clientId, agentId);
        if (!isOwnClient) {
            return res.status(403).json({ message: 'You are not allowed to access this client' });
        }
        next();
    }
    catch (err) {
        next(err);
    }
}
async function loadEstimateId(req, res, next) {
    try {
        const estimate = await estimateService.get({ estimateId: +req.params.estimateId });
        const [hasValidSignature, borrowedAgentId] = await agentService.checkSignature(estimate.clientId.toString(), req.query['s']);
        if (!hasValidSignature) {
            return res.status(403).json({ message: 'Invalid signature' });
        }
        if (borrowedAgentId) {
            req.user.sub = String(borrowedAgentId);
            return next();
        }
        const isOwnEstimate = await estimateService.checkOwnership({
            estimateId: +req.params.estimateId,
            userId: Number(req.user.sub),
            userRole: UserRole.Agent,
        });
        if (!isOwnEstimate) {
            return res.status(403).json({ message: 'You are not allowed to access this estimate' });
        }
        next();
    }
    catch (err) {
        next(err);
    }
}
router.post('/client', async (req, res, next) => {
    try {
        const { error, value } = agentsCreateClientSchema.validate({
            ...req.body,
            status: true,
            agentId: req.user.sub,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await agentService.createClient(value));
    }
    catch (err) {
        next(err);
    }
});
router.get('/client', async (req, res, next) => {
    try {
        const { error, value } = agentGetClientsSchema.validate({
            ...req.query,
            agentId: req.user.sub,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await agentService.getClients(value));
    }
    catch (err) {
        next(err);
    }
});
router.get('/client/:clientId', loadClientId, async (req, res, next) => {
    try {
        const { s: _s, ...query } = req.query;
        const { error, value } = agentGetSingleClientsSchema.validate({
            ...query,
            clientId: req.params.clientId,
            agentId: req.user.sub,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await agentService.getClients(value));
    }
    catch (err) {
        next(err);
    }
});
router.patch('/client/:clientId', loadClientId, async (req, res, next) => {
    try {
        const { error, value } = agentUpdateClientSchema.validate({
            ...req.body,
            clientId: req.params.clientId,
            agentId: req.user.sub,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await agentService.updateClient(value));
    }
    catch (err) {
        next(err);
    }
});
router.post('/estimate/:clientId', loadClientId, async (req, res, next) => {
    try {
        const { error, value } = agentsCreateEstimateSchema.validate({
            ...req.body,
            clientId: req.params.clientId,
            agentId: req.user.sub,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await agentService.createEstimate(value));
    }
    catch (err) {
        next(err);
    }
});
router.get('/estimate/:clientId', loadClientId, async (req, res, next) => {
    try {
        const { error, value } = agentsGetEstimateSchema.validate({
            clientId: req.params.clientId,
            agentId: req.user.sub,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await agentService.getEstimate(value));
    }
    catch (err) {
        next(err);
    }
});
router.post('/estimate/:estimateId/send', loadEstimateId, async (req, res, next) => {
    try {
        const { error, value } = agentsSendEstimateSchema.validate({
            estimateId: req.params.estimateId,
            agentId: req.user.sub,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        const body = await agentService.sendEstimate(value);
        res.json(body);
        try {
            const estimateId = +req.params.estimateId;
            const estimate = await estimateService.get({ estimateId });
            const client = await userService.info(estimate.clientId);
            const personSearchParams = client.externalId
                ? { id: client.externalId }
                : { email: client.email };
            const bossPersons = await bossService.getPeople(personSearchParams);
            if (bossPersons?.people?.[0]?.id) {
                const addressShort = estimate.payload.address
                    ? baseEventCollectionSelector.addressShort(estimate.payload.address)
                    : 'unknown address';
                const price = new Intl.NumberFormat('en-US', {
                    style: 'currency',
                    currency: 'USD',
                    notation: 'compact',
                }).format(estimate.estimate);
                const estimateUrl = baseEventCollectionSelector.getEstimateUrl(estimate);
                await bossService.noteCreate({
                    personId: bossPersons.people[0].id,
                    subject: 'Estimate sent to the client via email',
                    body: `<p><b>${price}</b> property at <b>${addressShort}, ${estimate.payload.address?.city}</b>. Click <a href="${estimateUrl}" target="__blank">here</a> to view details.</p>`,
                    isHtml: true,
                });
            }
        }
        catch (e) {
            console.error('Error creating note in Boss', e);
        }
    }
    catch (err) {
        next(err);
    }
});
router.patch('/estimate/:estimateId', loadEstimateId, async (req, res, next) => {
    try {
        const { error, value } = agentsUpdateEstimateSchema.validate({
            ...req.body,
            estimateId: req.params.estimateId,
            agentId: req.user.sub,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        const { agentId: _agentId, ...estimateParams } = value;
        res.json(await agentService.updateEstimate(estimateParams));
    }
    catch (err) {
        next(err);
    }
});
router.delete('/estimate/:estimateId', loadEstimateId, async (req, res, next) => {
    try {
        const { error, value } = agentsDeleteEstimateSchema.validate({
            estimateId: req.params.estimateId,
            agentId: req.user.sub,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        await estimateService.delete({ estimateId: value.estimateId });
        res.json({ ok: true });
    }
    catch (err) {
        next(err);
    }
});
router.post('/messages/:clientId', loadClientId, async (req, res, next) => {
    try {
        const { error, value } = agentsCreateMessageSchema.validate({
            ...req.body,
            clientId: req.params.clientId,
            agentId: req.user.sub,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await agentService.createMessage(value));
    }
    catch (err) {
        next(err);
    }
});
router.get('/messages/:clientId', loadClientId, async (req, res, next) => {
    try {
        const { error, value } = agentsGetMessagesSchema.validate({
            clientId: req.params.clientId,
            agentId: req.user.sub,
            estimateId: req.query['estimateId'],
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await agentService.getMessages(value));
    }
    catch (err) {
        next(err);
    }
});
router.get('/boss/people', async (req, res, next) => {
    try {
        const { error, value } = agentGetBossPeopleSchema.validate({
            ...req.query,
            agentId: req.user.sub,
            assignedUserId: req.user?.external?.fub_id,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await agentService.getBossPeople(value));
    }
    catch (err) {
        next(err);
    }
});
router.post('/boss/people', async (req, res, next) => {
    try {
        const { error, value } = agentGetBossPeopleSchema.validate({
            ...req.query,
            agentId: req.user.sub,
            assignedUserId: req.user?.external?.fub_id,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await agentService.syncBossPeople(value));
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=agent.js.map