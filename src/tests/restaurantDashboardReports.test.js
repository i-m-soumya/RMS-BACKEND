import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import test from 'node:test';
import { v4 as uuidv4 } from 'uuid';
import { getAdminDashboardSnapshot } from '../api/controllers/adminDashboardController.js';
import { getRestaurantReports } from '../api/controllers/restaurantReportsController.js';
import { requireRoles } from '../api/middleware/roles.js';
import { restaurantReportsQuerySchema } from '../api/validators/restaurantReports.js';
import db from '../db/connection.js';

const fixtures = [];
const reportDate = new Date().toISOString().slice(0, 10);

function app(restaurantId, role = 'restaurant_admin') {
  const server = express();
  server.use(express.json());
  server.use((req, _res, next) => { req.user = { restaurantId, role }; next(); });
  server.get('/dashboard', requireRoles(['restaurant_admin', 'waiter', 'chef']), getAdminDashboardSnapshot);
  server.get('/reports', requireRoles(['restaurant_admin']), (req, res, next) => {
    const parsed = restaurantReportsQuerySchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message });
    return getRestaurantReports(req, res, next);
  });
  return server;
}

async function createTenant(amount, suffix) {
  const ids = Object.fromEntries(['restaurant', 'staff', 'customer', 'floor', 'table', 'session', 'menuItem', 'order', 'orderItem', 'bill', 'line'].map((key) => [key, uuidv4()]));
  fixtures.push(ids);
  await db('restaurants').insert({
    id: ids.restaurant, name: `Dashboard ${suffix}`, legal_name: `Dashboard ${suffix}`, slug: `dashboard-${suffix}-${ids.restaurant.slice(0, 8)}`,
    contact_email: `dashboard-${suffix}-${ids.restaurant}@test.local`, address: 'Test address', city: 'Test', state: 'Test', pincode: '400001',
    timezone: 'UTC', status: 'active',
  });
  await db('staff').insert({ id: ids.staff, restaurant_id: ids.restaurant, name: `Test ${suffix}`, email: `${ids.staff}@test.local`, password_hash: 'test', role: 'restaurant_admin', access: 'active' });
  await db('customers').insert({ id: ids.customer, name: `Customer ${suffix}` });
  await db('floors').insert({ id: ids.floor, restaurant_id: ids.restaurant, name: 'Ground', display_order: 1, is_active: 1 });
  await db('tables').insert({ id: ids.table, restaurant_id: ids.restaurant, floor_id: ids.floor, table_number: '1', capacity: 2, seating_capacity: 2, status: 'occupied', is_active: 1 });
  await db('sessions').insert({ id: ids.session, restaurant_id: ids.restaurant, table_id: ids.table, opened_by_staff_id: ids.staff, status: 'active' });
  await db('menu_items').insert({ id: ids.menuItem, restaurant_id: ids.restaurant, name: 'Included item', mrp: amount, price: amount, dietary_type: 'veg' });
  await db('orders').insert({ id: ids.order, restaurant_id: ids.restaurant, session_id: ids.session, customer_id: ids.customer, placed_by: 'customer', status: 'pending', table_label: '1' });
  await db('order_items').insert({ id: ids.orderItem, order_id: ids.order, menu_item_id: ids.menuItem, item_name_snapshot: 'Included item', mrp_snapshot: amount, unit_price_snapshot: amount, quantity: 1, subtotal: amount });
  await db('bills').insert({
    id: ids.bill, restaurant_id: ids.restaurant, session_id: ids.session, bill_version: 1, is_active: 1,
    generated_by_staff_id: ids.staff, invoice_number: `T-${ids.bill.slice(0, 20)}`, financial_year: '2026-27', restaurant_name_snapshot: `Dashboard ${suffix}`,
    restaurant_address_snapshot: 'Test address', subtotal: amount, cgst_rate_snapshot: 2.5, sgst_rate_snapshot: 2.5, igst_rate_snapshot: 0,
    total_amount: amount * 1.05, payment_status: 'paid', payment_method: 'cash', paid_at: new Date(`${reportDate}T12:00:00.000Z`),
  });
  await db('bill_line_items').insert({
    id: ids.line, bill_id: ids.bill, order_id: ids.order, order_item_id: ids.orderItem, item_name: 'Included item',
    mrp: amount, unit_price: amount, discount_amount: 0, discount_percentage: 0, quantity: 1,
    item_subtotal: amount, addons_total: 5, line_total: amount + 5,
  });
  return ids;
}

async function cleanup() {
  for (const ids of fixtures.splice(0)) {
    await db('bill_line_items').where({ id: ids.line }).delete();
    await db('bills').where({ id: ids.bill }).delete();
    await db('order_items').where({ id: ids.orderItem }).delete();
    await db('orders').where({ id: ids.order }).delete();
    await db('menu_items').where({ id: ids.menuItem }).delete();
    await db('sessions').where({ id: ids.session }).delete();
    await db('tables').where({ id: ids.table }).delete();
    await db('floors').where({ id: ids.floor }).delete();
    await db('customers').where({ id: ids.customer }).delete();
    await db('staff').where({ id: ids.staff }).delete();
    await db('restaurants').where({ id: ids.restaurant }).delete();
  }
}

test.before(async () => { await cleanup(); });
test.after(async () => { await cleanup(); await db.destroy(); });

test('restaurant dashboard and reports are tenant-scoped for every allowed dashboard role', async () => {
  const tenantA = await createTenant(100, 'tenant-a');
  await createTenant(900, 'tenant-b');

  for (const role of ['restaurant_admin', 'waiter', 'chef']) {
    const dashboard = await request(app(tenantA.restaurant, role)).get('/dashboard');
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.body.activeSessions, 1);
    assert.equal(dashboard.body.ordersInProgress, 1);
    assert.equal(dashboard.body.revenueToday, 110);
  }

  const response = await request(app(tenantA.restaurant)).get(`/reports?start_date=${reportDate}&end_date=${reportDate}`);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data.daily_sales, [{
    date: reportDate, subtotal: 100, addons_total: 5, sales: 105,
    cgst: 2.5, sgst: 2.5, igst: 0, tax: 5, total: 110,
  }]);
  assert.deepEqual(response.body.data.item_wise, [{ item_name: 'Included item', quantity: 1, subtotal: 100, addons_total: 5, sales: 105 }]);
  assert.deepEqual(response.body.data.payment_methods, [{ method: 'cash', sales: 105, tax: 5, total: 110 }]);
  assert.deepEqual(response.body.data.gst, [{ date: reportDate, cgst: 2.5, sgst: 2.5, igst: 0, total: 5 }]);
});

test('restaurant reports reject missing and reversed date ranges', async () => {
  const tenant = await createTenant(10, 'validation');
  assert.equal((await request(app(tenant.restaurant)).get('/reports')).status, 400);
  assert.equal((await request(app(tenant.restaurant)).get('/reports?start_date=2026-02-02&end_date=2026-02-01')).status, 400);
});
