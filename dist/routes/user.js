import { Router } from 'express';
import { userUpdateSchema } from '../validate/user.js';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { userService } from '../services/instances.js';
const router = Router();
router.patch('/', requireAuth, async (req, res, next) => {
    try {
        const { error, value } = userUpdateSchema.validate({
            ...req.body,
            clientId: req.user.sub,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await userService.update(value));
    }
    catch (err) {
        next(err);
    }
});
router.get('/me', requireAuth, async (req, res, next) => {
    try {
        res.json(await userService.info(Number(req.user.sub)));
    }
    catch (err) {
        next(err);
    }
});
router.get('/agent', optionalAuth, async (req, res, next) => {
    try {
        const agent = await userService.agent(req.user?.sub ? Number(req.user.sub) : undefined);
        if (!agent) {
            return res.status(404).json({ message: 'Agent not found' });
        }
        res.json(agent);
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=user.js.map