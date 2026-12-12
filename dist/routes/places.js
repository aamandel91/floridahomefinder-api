import { Router } from 'express';
import joi from 'joi';
import { repliersService } from '../services/instances.js';
const router = Router();
const placesSchema = joi.object().keys({
    lat: joi
        .string()
        .regex(/^(-?\d+(\.\d+)?)$/)
        .required(),
    long: joi
        .string()
        .regex(/^(-?\d+(\.\d+)?)$/)
        .required(),
});
router.get('/', async (req, res, next) => {
    try {
        const { error, value } = placesSchema.validate(req.query);
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        res.json(await repliersService.listings.places(value));
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=places.js.map