import { Router } from 'express';
import { autosuggestAddressSchema, autosuggestSchema, } from '../validate/autosuggest.js';
import { RplClass } from '../types/repliers.js';
import config from '../config.js';
import { autosuggestService, listingsService } from '../services/instances.js';
const router = Router();
router.get('/', async (req, res, next) => {
    try {
        const { error, value } = autosuggestSchema.validate(req.query);
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await autosuggestService.search(value));
    }
    catch (err) {
        next(err);
    }
});
router.get('/locations', async (req, res, next) => {
    try {
        const params = {
            class: [RplClass.residential, RplClass.condo],
            boardId: config.settings.locations.boardId,
            dropCoordinates: config.settings.locations.drop_coordinates,
            activeCountLimit: config.settings.locations.active_count_limit,
        };
        const result = await listingsService.locations(params);
        if (result && typeof result === 'object' && 'expires' in result) {
            res.set('Cache-Control', `private, max-age = ${result.expires}`);
            res.json(result.result);
        }
        else {
            res.json(result);
        }
    }
    catch (err) {
        next(err);
    }
});
router.get('/address', async (req, res, next) => {
    try {
        const { error, value } = autosuggestAddressSchema.validate(req.query);
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await autosuggestService.address(value));
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=autosuggest.js.map