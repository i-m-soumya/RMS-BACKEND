import { z } from 'zod';

const uuidSchema = z.string().uuid();

export const ratingSessionParamSchema = z.object({
  slug: z.string().min(2).max(120).regex(/^[a-z0-9-]+$/),
  id: uuidSchema,
});

export const createSessionRatingSchema = z.object({
  overall_rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional(),
  item_ratings: z.array(z.object({
    menu_item_id: uuidSchema,
    rating: z.number().int().min(1).max(5),
  })).max(100).optional().default([]).refine(
    (items) => new Set(items.map((item) => item.menu_item_id)).size === items.length,
    'Each menu item may be rated only once.',
  ),
});
