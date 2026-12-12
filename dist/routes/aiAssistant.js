import { Router } from 'express';
import joi from 'joi';
import rateLimit from 'express-rate-limit';
import { optionalAuth } from '../middleware/auth.js';
import { runAssistantChat } from '../services/aiAssistant.js';
const router = Router();
const chatSchema = joi.object({
    message: joi.string().trim().min(1).max(4000).required(),
    nlpId: joi.string().trim().max(128),
    history: joi
        .array()
        .items(joi.object({
        role: joi.string().valid('user', 'assistant').required(),
        content: joi.string().max(8000).required(),
    }))
        .max(12),
});
const assistantRateLimit = rateLimit({
    windowMs: 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
        res.status(429).json({ message: 'Too many assistant requests — please wait a moment.' });
    },
});
router.post('/chat', assistantRateLimit, optionalAuth, async (req, res, next) => {
    try {
        const { error, value } = chatSchema.validate(req.body);
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        const result = await runAssistantChat({
            message: value.message,
            nlpId: value.nlpId,
            history: value.history,
        });
        res.json(result);
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=aiAssistant.js.map