import { Router } from 'express';
import { favoritesCreateSchema, favoritesDeleteSchema, } from '../validate/favorites.js';
import { requireAuth } from '../middleware/auth.js';
import { favoritesService } from '../services/instances.js';
const router = Router();
router.post('/', requireAuth, async (req, res, next) => {
    try {
        const { error, value } = favoritesCreateSchema.validate({
            ...req.body,
            clientId: req.user.sub,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await favoritesService.add(value));
    }
    catch (err) {
        next(err);
    }
});
router.get('/', requireAuth, async (req, res, next) => {
    try {
        res.json(await favoritesService.get(Number(req.user.sub)));
    }
    catch (err) {
        next(err);
    }
});
router.delete('/:favoriteId', requireAuth, async (req, res, next) => {
    try {
        const { error, value } = favoritesDeleteSchema.validate({
            clientId: req.user.sub,
            favoriteId: req.params.favoriteId,
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await favoritesService.delete(value.clientId, value.favoriteId));
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=favorites.js.map