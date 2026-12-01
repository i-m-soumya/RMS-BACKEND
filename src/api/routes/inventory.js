import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import { requireRoles } from '../middleware/roles.js';
import { requireOnboardingOwnerDuringSetup } from '../controllers/signupController.js';
import { validate } from '../middleware/validate.js';
import {
  adjustIngredient,
  createIngredient,
  deleteIngredient,
  listIngredients,
  listStockMovements,
  updateIngredient,
} from '../controllers/inventoryController.js';
import {
  adjustIngredientSchema,
  createIngredientSchema,
  ingredientIdParamSchema,
  listMovementsQuerySchema,
  updateIngredientSchema,
} from '../validators/inventory.js';

const router = express.Router();
router.use(authenticateToken, requireRoles(['restaurant_admin']));

router.get('/ingredients', listIngredients);
router.post('/ingredients', requireOnboardingOwnerDuringSetup, validate(createIngredientSchema), createIngredient);
router.put('/ingredients/:id', validate(ingredientIdParamSchema, 'params'), validate(updateIngredientSchema), updateIngredient);
router.delete('/ingredients/:id', validate(ingredientIdParamSchema, 'params'), deleteIngredient);
router.post('/ingredients/:id/adjust', requireOnboardingOwnerDuringSetup, validate(ingredientIdParamSchema, 'params'), validate(adjustIngredientSchema), adjustIngredient);
router.get('/movements', validate(listMovementsQuerySchema, 'query'), listStockMovements);

export default router;
