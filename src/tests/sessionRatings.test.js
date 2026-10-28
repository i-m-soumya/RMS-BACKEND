import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import test from 'node:test';
import { v4 as uuidv4 } from 'uuid';
import db from '../db/connection.js';
import restaurantRoutes from '../api/routes/restaurants.js';
import { listRecentRatings } from '../api/controllers/ratingController.js';

const created = {
  customers: [],
  sessions: [],
  guestTokens: [],
  orders: [],
  orderItems: [],
  bills: [],
  billLines: [],
  ratings: [],
  menuItems: [],
};
let restaurantA;
let restaurantB;
let customer;
let tableA;
let tableB;
let ratedItem;
let excludedItem;
let guestTokenA;
let guestTokenB;
let sessionA;
let sessionB;
let priorSession;
let priorRating;
let originalMenuRating;

const app = express();
app.use(express.json());
app.use('/api/restaurants', restaurantRoutes);
app.get('/api/admin/ratings', (req, _res, next) => {
  req.user = { restaurantId: req.headers['x-test-restaurant-id'] };
  next();
}, listRecentRatings);

async function createSession(restaurant, table, status = 'active') {
  const id = uuidv4();
  const now = new Date();
  const [staff] = await db('staff').where({ restaurant_id: restaurant.id, role: 'waiter' }).select('id').limit(1);
  const session = {
    id,
    restaurant_id: restaurant.id,
    table_id: table.id,
    opened_by_staff_id: staff.id,
    opened_by_customer_id: null,
    status,
    opened_at: now,
    created_at: now,
    updated_at: now,
  };
  await db('sessions').insert(session);
  created.sessions.push(id);
  return session;
}

async function createGuestToken(restaurant, session) {
  const token = uuidv4();
  await db('customer_guest_tokens').insert({
    id: uuidv4(),
    customer_id: customer.id,
    token,
    restaurant_id: restaurant.id,
    session_id: session.id,
    is_merged: 0,
    expires_at: new Date(Date.now() + 60 * 60 * 1000),
    created_at: new Date(),
  });
  created.guestTokens.push(token);
  return token;
}

async function createBill() {
  const id = uuidv4();
  const now = new Date();
  const staff = await db('staff').where({ restaurant_id: restaurantA.id, role: 'waiter' }).first();
  await db('bills').insert({
    id,
    restaurant_id: restaurantA.id,
    session_id: sessionA.id,
    bill_version: 1,
    is_active: 1,
    generated_by_staff_id: staff.id,
    invoice_number: `RATING-${id.slice(0, 8)}`,
    financial_year: '26-27',
    restaurant_name_snapshot: restaurantA.name,
    restaurant_address_snapshot: restaurantA.address || 'Test address',
    subtotal: 100,
    total_amount: 105,
    payment_status: 'pending',
    created_at: now,
    updated_at: now,
  });
  created.bills.push(id);
  const line = await db('order_items')
    .join('orders', 'orders.id', 'order_items.order_id')
    .where({ 'orders.session_id': sessionA.id, 'orders.status': 'served' })
    .select(
      'order_items.id as order_item_id',
      'order_items.order_id',
      'order_items.item_name_snapshot',
      'order_items.mrp_snapshot',
      'order_items.unit_price_snapshot',
      'order_items.discount_amount_snapshot',
      'order_items.discount_percentage_snapshot',
      'order_items.quantity',
      'order_items.subtotal',
    )
    .first();
  const billLineId = uuidv4();
  await db('bill_line_items').insert({
    id: billLineId,
    bill_id: id,
    order_id: line.order_id,
    order_item_id: line.order_item_id,
    item_name: line.item_name_snapshot,
    mrp: line.mrp_snapshot,
    unit_price: line.unit_price_snapshot,
    discount_amount: line.discount_amount_snapshot,
    discount_percentage: line.discount_percentage_snapshot,
    quantity: line.quantity,
    item_subtotal: line.subtotal,
    line_total: line.subtotal,
    created_at: now,
  });
  created.billLines.push(billLineId);
}

async function setup() {
  restaurantA = await db('restaurants').where({ slug: 'test-restaurant-a' }).first();
  restaurantB = await db('restaurants').where({ slug: 'test-restaurant-b' }).first();
  tableA = await db('tables').where({ restaurant_id: restaurantA.id }).first();
  tableB = await db('tables').where({ restaurant_id: restaurantB.id }).first();
  const menuItems = await db('menu_items')
    .where({ restaurant_id: restaurantA.id })
    .whereNull('deleted_at')
    .orderBy('id')
    .limit(2);
  ratedItem = menuItems[0];
  if (!menuItems[1]) {
    excludedItem = {
      id: uuidv4(),
      restaurant_id: restaurantA.id,
      name: 'Excluded rating item',
      mrp: 40,
      price: 40,
      item_type: 'regular',
      dietary_type: 'veg',
      spice_level: 'none',
      is_available: 1,
      is_featured: 0,
      average_rating: 0,
      rating_count: 0,
      show_ratings: 1,
      min_ratings_to_show: 0,
      display_order: 2,
      created_at: new Date(),
      updated_at: new Date(),
    };
    await db('menu_items').insert(excludedItem);
    created.menuItems.push(excludedItem.id);
  } else {
    excludedItem = menuItems[1];
  }
  assert.ok(restaurantA && restaurantB && tableA && tableB && ratedItem && excludedItem, 'Seeded tenant fixtures must exist');

  customer = { id: uuidv4() };
  await db('customers').insert({
    id: customer.id,
    name: 'Rating Test Customer',
    is_registered: 0,
    created_at: new Date(),
    updated_at: new Date(),
  });
  created.customers.push(customer.id);

  sessionA = await createSession(restaurantA, tableA);
  sessionB = await createSession(restaurantB, tableB);
  priorSession = await createSession(restaurantA, tableA, 'closed');
  guestTokenA = await createGuestToken(restaurantA, sessionA);
  guestTokenB = await createGuestToken(restaurantB, sessionB);

  const orderId = uuidv4();
  const rejectedOrderId = uuidv4();
  const now = new Date();
  await db('orders').insert([
    {
      id: orderId,
      restaurant_id: restaurantA.id,
      session_id: sessionA.id,
      customer_id: customer.id,
      placed_by: 'customer',
      status: 'served',
      table_label: String(tableA.table_number),
      is_direct_order: 0,
      created_at: now,
      updated_at: now,
    },
    {
      id: rejectedOrderId,
      restaurant_id: restaurantA.id,
      session_id: sessionA.id,
      customer_id: customer.id,
      placed_by: 'customer',
      status: 'rejected',
      table_label: String(tableA.table_number),
      is_direct_order: 0,
      created_at: now,
      updated_at: now,
    },
  ]);
  created.orders.push(orderId, rejectedOrderId);
  const servedItemId = uuidv4();
  const rejectedItemId = uuidv4();
  await db('order_items').insert([
    {
      id: servedItemId,
      order_id: orderId,
      menu_item_id: ratedItem.id,
      item_name_snapshot: ratedItem.name,
      mrp_snapshot: ratedItem.mrp,
      unit_price_snapshot: ratedItem.price,
      discount_amount_snapshot: 0,
      discount_percentage_snapshot: 0,
      quantity: 1,
      status: 'served',
      subtotal: ratedItem.price,
      created_at: now,
      updated_at: now,
    },
    {
      id: rejectedItemId,
      order_id: rejectedOrderId,
      menu_item_id: excludedItem.id,
      item_name_snapshot: excludedItem.name,
      mrp_snapshot: excludedItem.mrp,
      unit_price_snapshot: excludedItem.price,
      discount_amount_snapshot: 0,
      discount_percentage_snapshot: 0,
      quantity: 1,
      status: 'served',
      subtotal: excludedItem.price,
      created_at: now,
      updated_at: now,
    },
  ]);
  created.orderItems.push(servedItemId, rejectedItemId);

  priorRating = uuidv4();
  const priorSessionForRating = await createSession(restaurantA, tableA, 'closed');
  await db('ratings').insert({
    id: priorRating,
    restaurant_id: restaurantA.id,
    session_id: priorSessionForRating.id,
    customer_id: customer.id,
    overall_rating: 5,
    overall_comment: null,
    is_guest_rating: 1,
    submitted_at: now,
  });
  created.ratings.push(priorRating);
  await db('item_ratings').insert({
    id: uuidv4(),
    rating_id: priorRating,
    menu_item_id: ratedItem.id,
    item_name_snapshot: ratedItem.name,
    rating: 2,
    created_at: now,
  });

  originalMenuRating = {
    average_rating: ratedItem.average_rating,
    rating_count: ratedItem.rating_count,
    show_ratings: ratedItem.show_ratings,
    min_ratings_to_show: ratedItem.min_ratings_to_show,
  };
  await db('menu_items').where({ id: ratedItem.id }).update({ average_rating: 5, rating_count: 77 });
}

async function cleanup() {
  if (created.ratings.length) await db('item_ratings').whereIn('rating_id', created.ratings).delete();
  if (created.billLines.length) await db('bill_line_items').whereIn('id', created.billLines).delete();
  if (created.bills.length) await db('bills').whereIn('id', created.bills).delete();
  if (created.ratings.length) await db('ratings').whereIn('id', created.ratings).delete();
  if (created.orders.length) await db('order_items').whereIn('order_id', created.orders).delete();
  if (created.orders.length) await db('orders').whereIn('id', created.orders).delete();
  if (created.guestTokens.length) await db('customer_guest_tokens').whereIn('token', created.guestTokens).delete();
  if (created.sessions.length) await db('sessions').whereIn('id', created.sessions).delete();
  if (originalMenuRating) await db('menu_items').where({ id: ratedItem.id }).update(originalMenuRating);
  if (created.menuItems.length) await db('menu_items').whereIn('id', created.menuItems).delete();
  if (created.customers.length) await db('customers').whereIn('id', created.customers).delete();
}

test('customers may submit one post-bill session rating with tenant and item ownership checks', async (t) => {
  await setup();
  try {
    await t.test('resolves table QR IDs only inside the restaurant tenant', async () => {
      const tableResponse = await request(app).get(`/api/restaurants/${restaurantA.id}/tables/${tableA.id}`);
      const foreignTableResponse = await request(app).get(`/api/restaurants/${restaurantA.id}/tables/${tableB.id}`);
      assert.equal(tableResponse.status, 200);
      assert.equal(tableResponse.body.id, tableA.id);
      assert.equal(foreignTableResponse.status, 404);
    });

    await t.test('rejects feedback before a bill is generated', async () => {
      const response = await request(app)
        .post(`/api/restaurants/${restaurantA.slug}/sessions/${sessionA.id}/rating`)
        .set('Authorization', `Bearer ${guestTokenA}`)
        .send({ overall_rating: 4 });
      assert.equal(response.status, 409, JSON.stringify(response.body));
      assert.equal(response.body.code, 'BILL_NOT_GENERATED');
    });

    await t.test('rejects invalid overall rating values', async () => {
      const response = await request(app)
        .post(`/api/restaurants/${restaurantA.slug}/sessions/${sessionA.id}/rating`)
        .set('Authorization', `Bearer ${guestTokenA}`)
        .send({ overall_rating: 6 });
      assert.equal(response.status, 422);
    });

    await t.test('honors show_ratings and min_ratings_to_show in the public menu', async () => {
      await db('menu_items').where({ id: ratedItem.id }).update({
        average_rating: 4.5,
        rating_count: 4,
        show_ratings: 1,
        min_ratings_to_show: 5,
      });
      const hidden = await request(app).get(`/api/restaurants/${restaurantA.slug}/menu`);
      const hiddenItem = hidden.body.flatMap((category) => category.items).find((item) => item.id === ratedItem.id);
      assert.equal(hiddenItem.average_rating, null);
      assert.equal(hiddenItem.rating_count, 0);

      await db('menu_items').where({ id: ratedItem.id }).update({ rating_count: 5 });
      const visible = await request(app).get(`/api/restaurants/${restaurantA.slug}/menu`);
      const visibleItem = visible.body.flatMap((category) => category.items).find((item) => item.id === ratedItem.id);
      assert.equal(visibleItem.average_rating, 4.5);
      assert.equal(visibleItem.rating_count, 5);

      await db('menu_items').where({ id: ratedItem.id }).update({ show_ratings: 0 });
      const disabled = await request(app).get(`/api/restaurants/${restaurantA.slug}/menu`);
      const disabledItem = disabled.body.flatMap((category) => category.items).find((item) => item.id === ratedItem.id);
      assert.equal(disabledItem.average_rating, null);
      assert.equal(disabledItem.rating_count, 0);
      await db('menu_items').where({ id: ratedItem.id }).update({ show_ratings: 1, rating_count: 77 });
    });

    await createBill();

    await t.test('rejects item ratings outside billable session orders', async () => {
      const response = await request(app)
        .post(`/api/restaurants/${restaurantA.slug}/sessions/${sessionA.id}/rating`)
        .set('Authorization', `Bearer ${guestTokenA}`)
        .send({
          overall_rating: 4,
          item_ratings: [{ menu_item_id: excludedItem.id, rating: 5 }],
        });
      assert.equal(response.status, 422, JSON.stringify(response.body));
      assert.equal(response.body.code, 'ITEM_NOT_IN_SESSION');
    });

    await t.test('rejects a customer token for a foreign tenant session', async () => {
      const response = await request(app)
        .post(`/api/restaurants/${restaurantB.slug}/sessions/${sessionB.id}/rating`)
        .set('Authorization', `Bearer ${guestTokenA}`)
        .send({ overall_rating: 4 });
      assert.equal(response.status, 403);
    });

    await t.test('does not resolve a session under a different restaurant slug', async () => {
      const response = await request(app)
        .post(`/api/restaurants/${restaurantB.slug}/sessions/${sessionA.id}/rating`)
        .set('Authorization', `Bearer ${guestTokenA}`)
        .send({ overall_rating: 4 });
      assert.equal(response.status, 404);
    });

    let ratingId;
    await t.test('saves overall and item ratings and recomputes stored aggregates', async () => {
      const response = await request(app)
        .post(`/api/restaurants/${restaurantA.slug}/sessions/${sessionA.id}/rating`)
        .set('Authorization', `Bearer ${guestTokenA}`)
        .send({
          overall_rating: 4,
          comment: 'Great meal',
          item_ratings: [{ menu_item_id: ratedItem.id, rating: 4 }],
        });
      assert.equal(response.status, 201, JSON.stringify(response.body));
      ratingId = response.body.data.id;
      created.ratings.push(ratingId);

      const [savedRating] = await db('ratings').where({ id: ratingId });
      const [savedItem] = await db('menu_items').where({ id: ratedItem.id });
      assert.equal(savedRating.overall_rating, 4);
      assert.equal(savedRating.overall_comment, 'Great meal');
      assert.equal(Number(savedItem.average_rating), 3);
      assert.equal(Number(savedItem.rating_count), 2);
    });

    await t.test('returns conflict for a duplicate session submission', async () => {
      const response = await request(app)
        .post(`/api/restaurants/${restaurantA.slug}/sessions/${sessionA.id}/rating`)
        .set('Authorization', `Bearer ${guestTokenA}`)
        .send({ overall_rating: 5 });
      assert.equal(response.status, 409);
      assert.equal(response.body.code, 'RATING_ALREADY_SUBMITTED');
    });

    await t.test('lists only ratings belonging to the authenticated tenant', async () => {
      const tenantAResponse = await request(app)
        .get('/api/admin/ratings')
        .set('x-test-restaurant-id', restaurantA.id);
      const tenantBResponse = await request(app)
        .get('/api/admin/ratings')
        .set('x-test-restaurant-id', restaurantB.id);
      assert.equal(tenantAResponse.status, 200);
      assert.ok(tenantAResponse.body.data.some((rating) => rating.id === ratingId));
      assert.equal(tenantBResponse.status, 200);
      assert.equal(tenantBResponse.body.data.some((rating) => rating.id === ratingId), false);
    });
  } finally {
    await cleanup();
  }
});

process.on('exit', async () => {
  await db.destroy();
});
