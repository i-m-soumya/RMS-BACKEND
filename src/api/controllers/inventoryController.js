import { randomUUID } from 'node:crypto';
import db from '../../db/connection.js';

const ingredientFields = ['id', 'name', 'unit', 'current_qty', 'low_stock_threshold', 'is_active', 'created_at', 'updated_at'];

function asMilliunits(value) {
  return Math.round(Number(value) * 1000);
}

function asQuantity(milliunits) {
  return (milliunits / 1000).toFixed(3);
}

function isDuplicateName(error) {
  return error.code === 'ER_DUP_ENTRY' || error.errno === 1062;
}

function duplicateNameResponse(res) {
  return res.status(409).json({ error: 'An active ingredient with this name already exists' });
}

export async function listIngredients(req, res, next) {
  try {
    const data = await db('ingredients')
      .where({ restaurant_id: req.user.restaurantId })
      .whereNull('deleted_at')
      .select(ingredientFields)
      .orderBy('name');
    return res.json({ data });
  } catch (error) {
    return next(error);
  }
}

export async function createIngredient(req, res, next) {
  const now = new Date();
  const ingredient = {
    id: randomUUID(),
    restaurant_id: req.user.restaurantId,
    name: req.body.name,
    unit: req.body.unit,
    current_qty: '0.000',
    low_stock_threshold: asQuantity(asMilliunits(req.body.low_stock_threshold)),
    is_active: req.body.is_active ? 1 : 0,
    created_at: now,
    updated_at: now,
  };

  try {
    await db('ingredients').insert(ingredient);
    return res.status(201).json({ data: { ...ingredient, is_active: Boolean(ingredient.is_active) } });
  } catch (error) {
    if (isDuplicateName(error)) return duplicateNameResponse(res);
    return next(error);
  }
}

export async function updateIngredient(req, res, next) {
  try {
    const updates = { ...req.body, updated_at: new Date() };
    const updated = await db('ingredients')
      .where({ id: req.params.id, restaurant_id: req.user.restaurantId })
      .whereNull('deleted_at')
      .update(updates);
    if (!updated) return res.status(404).json({ error: 'Ingredient not found' });

    const [data] = await db('ingredients')
      .where({ id: req.params.id, restaurant_id: req.user.restaurantId })
      .whereNull('deleted_at')
      .select(ingredientFields)
      .limit(1);
    return res.json({ data });
  } catch (error) {
    if (isDuplicateName(error)) return duplicateNameResponse(res);
    return next(error);
  }
}

export async function deleteIngredient(req, res, next) {
  try {
    const now = new Date();
    const updated = await db('ingredients')
      .where({ id: req.params.id, restaurant_id: req.user.restaurantId })
      .whereNull('deleted_at')
      .update({ deleted_at: now, is_active: 0, updated_at: now });
    if (!updated) return res.status(404).json({ error: 'Ingredient not found' });
    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
}

export async function adjustIngredient(req, res, next) {
  const restaurantId = req.user.restaurantId;
  const ingredientId = req.params.id;
  const qtyDelta = asMilliunits(req.body.qty_delta);
  const now = new Date();

  try {
    const result = await db.transaction(async (trx) => {
      const [ingredient] = await trx('ingredients')
        .where({ id: ingredientId, restaurant_id: restaurantId })
        .whereNull('deleted_at')
        .forUpdate()
        .select('id', 'name', 'current_qty', 'low_stock_threshold')
        .limit(1);
      if (!ingredient) return null;

      const previousQty = asMilliunits(ingredient.current_qty);
      const nextQty = previousQty + qtyDelta;
      const movement = {
        id: randomUUID(),
        restaurant_id: restaurantId,
        ingredient_id: ingredientId,
        type: req.body.type,
        qty_delta: asQuantity(qtyDelta),
        note: req.body.note || null,
        staff_id: req.user.id,
        created_at: now,
      };

      await trx('ingredients')
        .where({ id: ingredientId, restaurant_id: restaurantId })
        .whereNull('deleted_at')
        .update({ current_qty: asQuantity(nextQty), updated_at: now });
      await trx('stock_movements').insert(movement);

      const crossedLowStock = previousQty > asMilliunits(ingredient.low_stock_threshold)
        && nextQty <= asMilliunits(ingredient.low_stock_threshold);
      if (crossedLowStock) {
        const admins = await trx('staff')
          .where({ restaurant_id: restaurantId, role: 'restaurant_admin', access: 'active' })
          .whereNull('deleted_at')
          .select('id');
        if (admins.length) {
          await trx('notifications').insert(admins.map((admin) => ({
            id: randomUUID(),
            restaurant_id: restaurantId,
            recipient_type: 'staff',
            recipient_staff_id: admin.id,
            recipient_customer_id: null,
            type: 'low_stock',
            title: 'Low stock',
            body: `${ingredient.name} is at or below its low-stock threshold.`,
            reference_type: 'ingredient',
            reference_id: ingredientId,
            channel: 'in_app',
            is_read: 0,
            read_at: null,
            status: 'pending',
            expires_at: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
            created_at: now,
            updated_at: now,
          })));
        }
      }

      return { movement, current_qty: asQuantity(nextQty) };
    });

    if (!result) return res.status(404).json({ error: 'Ingredient not found' });
    return res.status(201).json({ data: result });
  } catch (error) {
    return next(error);
  }
}

export async function listStockMovements(req, res, next) {
  try {
    const page = req.query.page;
    const pageSize = req.query.pageSize;
    const base = db('stock_movements as movement')
      .join('ingredients as ingredient', 'ingredient.id', 'movement.ingredient_id')
      .leftJoin('staff', 'staff.id', 'movement.staff_id')
      .where('movement.restaurant_id', req.user.restaurantId)
      .modify((query) => {
        if (req.query.ingredient_id) query.andWhere('movement.ingredient_id', req.query.ingredient_id);
      })
      .orderBy('movement.created_at', 'desc')
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const [{ totalCount }] = await base.clone()
      .clearSelect()
      .clearOrder()
      .clear('limit')
      .clear('offset')
      .count({ totalCount: 'movement.id' });
    const data = await base.select(
      'movement.id',
      'movement.ingredient_id',
      'ingredient.name as ingredient_name',
      'movement.type',
      'movement.qty_delta',
      'movement.note',
      'movement.staff_id',
      'staff.name as staff_name',
      'movement.created_at',
    );
    return res.json({
      data,
      page,
      pageSize,
      totalCount: Number(totalCount),
      hasNextPage: page * pageSize < Number(totalCount),
    });
  } catch (error) {
    return next(error);
  }
}
