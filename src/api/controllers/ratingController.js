import { v4 as uuidv4 } from 'uuid';
import db from '../../db/connection.js';

function isDuplicateKey(error) {
  return error.code === 'ER_DUP_ENTRY';
}

export async function submitSessionRating(req, res, next) {
  try {
    const [restaurant] = await db('restaurants').where({ slug: req.params.slug }).select('id').limit(1);
    if (!restaurant || restaurant.id !== req.sessionAccess?.restaurantId) {
      return res.status(404).json({ code: 'SESSION_NOT_FOUND', error: 'Session not found for this restaurant.' });
    }

    const customerId = req.sessionAccess.customerId;
    const now = new Date();
    const ratingId = uuidv4();

    try {
      const result = await db.transaction(async (trx) => {
        const [session] = await trx('sessions')
          .where({ id: req.params.id, restaurant_id: restaurant.id })
          .forUpdate()
          .limit(1);
        if (!session) return { status: 404, body: { code: 'SESSION_NOT_FOUND', error: 'Session not found.' } };

        const activeBill = await trx('bills')
          .where({ session_id: session.id, restaurant_id: restaurant.id, is_active: 1 })
          .first();
        if (session.status !== 'closed' && !activeBill) {
          return { status: 409, body: { code: 'BILL_NOT_GENERATED', error: 'Feedback is available after the bill is generated.' } };
        }

        const billableItems = activeBill
          ? await trx('bill_line_items')
            .join('order_items', 'order_items.id', 'bill_line_items.order_item_id')
            .join('menu_items', 'menu_items.id', 'order_items.menu_item_id')
            .where('bill_line_items.bill_id', activeBill.id)
            .where('menu_items.restaurant_id', restaurant.id)
            .whereNotIn('order_items.status', ['rejected', 'excluded_from_bill'])
            .select('order_items.id', 'order_items.menu_item_id')
          : await trx('order_items')
            .join('orders', 'orders.id', 'order_items.order_id')
            .join('menu_items', 'menu_items.id', 'order_items.menu_item_id')
            .where({
              'orders.session_id': session.id,
              'orders.restaurant_id': restaurant.id,
              'orders.status': 'served',
              'menu_items.restaurant_id': restaurant.id,
            })
            .whereNotIn('order_items.status', ['rejected', 'excluded_from_bill'])
            .select('order_items.id', 'order_items.menu_item_id');
        const allowedItemIds = new Set(billableItems.map((item) => item.menu_item_id).filter(Boolean));
        const requestedItemRatings = req.body.item_ratings || [];
        if (requestedItemRatings.some((item) => !allowedItemIds.has(item.menu_item_id))) {
          return { status: 422, body: { code: 'ITEM_NOT_IN_SESSION', error: 'Ratings may only be submitted for items in this session’s billable orders.' } };
        }

        const [customer] = await trx('customers').where({ id: customerId }).select('id', 'is_registered').limit(1);
        if (!customer) return { status: 403, body: { code: 'CUSTOMER_NOT_IN_SESSION', error: 'Customer is not a member of this session.' } };

        await trx('ratings').insert({
          id: ratingId,
          restaurant_id: restaurant.id,
          session_id: session.id,
          customer_id: customer.id,
          overall_rating: req.body.overall_rating,
          overall_comment: req.body.comment || null,
          is_guest_rating: customer.is_registered ? 0 : 1,
          submitted_at: now,
        });

        if (requestedItemRatings.length) {
          const menuItems = await trx('menu_items')
            .where({ restaurant_id: restaurant.id })
            .whereIn('id', requestedItemRatings.map((item) => item.menu_item_id))
            .select('id', 'name');
          const namesById = new Map(menuItems.map((item) => [item.id, item.name]));
          await trx('item_ratings').insert(requestedItemRatings.map((item) => ({
            id: uuidv4(),
            rating_id: ratingId,
            menu_item_id: item.menu_item_id,
            item_name_snapshot: namesById.get(item.menu_item_id),
            rating: item.rating,
            created_at: now,
          })));

          for (const item of requestedItemRatings) {
            const [aggregate] = await trx('item_ratings')
              .where({ menu_item_id: item.menu_item_id })
              .avg({ average: 'rating' })
              .count({ count: '*' });
            await trx('menu_items')
              .where({ id: item.menu_item_id, restaurant_id: restaurant.id })
              .update({
                average_rating: Number(Number(aggregate.average).toFixed(2)),
                rating_count: Number(aggregate.count),
                updated_at: now,
              });
          }
        }

        return { status: 201, body: { data: { id: ratingId, session_id: session.id, submitted_at: now.toISOString() } } };
      });
      return res.status(result.status).json(result.body);
    } catch (error) {
      if (isDuplicateKey(error)) {
        return res.status(409).json({ code: 'RATING_ALREADY_SUBMITTED', error: 'Feedback has already been submitted for this session.' });
      }
      throw error;
    }
  } catch (error) {
    return next(error);
  }
}

export async function listRecentRatings(req, res, next) {
  try {
    const restaurantId = req.user.restaurantId;
    const ratings = await db('ratings as rating')
      .join('sessions as session', 'session.id', 'rating.session_id')
      .leftJoin('tables as table', 'table.id', 'session.table_id')
      .where('rating.restaurant_id', restaurantId)
      .select(
        'rating.id',
        'rating.session_id',
        'rating.customer_id',
        'rating.overall_rating',
        'rating.overall_comment',
        'rating.submitted_at',
        'table.table_number',
      )
      .orderBy('rating.submitted_at', 'desc')
      .limit(100);
    const itemRatings = ratings.length
      ? await db('item_ratings').whereIn('rating_id', ratings.map((rating) => rating.id))
        .select('rating_id', 'menu_item_id', 'item_name_snapshot', 'rating')
      : [];
    return res.json({
      data: ratings.map((rating) => ({
        ...rating,
        item_ratings: itemRatings.filter((item) => item.rating_id === rating.id),
      })),
    });
  } catch (error) {
    return next(error);
  }
}
