import { z } from 'zod';

const uuidSchema = z.string().uuid();
const quantitySchema = z.coerce.number()
  .finite()
  .min(-999999999.999)
  .max(999999999.999)
  .refine((value) => Number.isInteger(value * 1000), 'Quantity must have at most 3 decimal places');
const nonNegativeQuantitySchema = quantitySchema.refine((value) => value >= 0, 'Quantity cannot be negative');

export const ingredientIdParamSchema = z.object({ id: uuidSchema });

export const listMovementsQuerySchema = z.object({
  ingredient_id: uuidSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const createIngredientSchema = z.object({
  name: z.string().trim().min(1).max(150),
  unit: z.enum(['g', 'kg', 'ml', 'l', 'pcs']),
  low_stock_threshold: nonNegativeQuantitySchema,
  is_active: z.boolean().optional().default(true),
});

export const updateIngredientSchema = createIngredientSchema.partial()
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');

export const adjustIngredientSchema = z.object({
  qty_delta: quantitySchema.refine((value) => value !== 0, 'Quantity change cannot be zero'),
  type: z.enum(['purchase', 'adjustment', 'waste']),
  note: z.string().trim().max(500).optional().nullable(),
}).superRefine((value, context) => {
  if (value.type === 'purchase' && value.qty_delta < 0) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['qty_delta'], message: 'A purchase must increase stock' });
  }
  if (value.type === 'waste' && value.qty_delta > 0) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['qty_delta'], message: 'Waste must decrease stock' });
  }
});
