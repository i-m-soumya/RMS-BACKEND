import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import db from '../db/connection.js';
import inventoryRoutes from '../api/routes/inventory.js';
import { getJwtSecret } from '../config/runtime.js';
import { createStaffSession } from '../services/staffSessions.js';

const restaurantA = '00000000-0000-4000-8000-000000000002';
const restaurantB = '00000000-0000-4000-8000-000000000003';
const ingredientIds = [];
const sessionIds = [];

function app() {
  const server = express();
  server.use(express.json());
  server.use('/api/admin/inventory', inventoryRoutes);
  return server;
}

async function tokenFor(restaurantId, role = 'restaurant_admin') {
  const staff = await db('staff')
    .where({ restaurant_id: restaurantId, role, access: 'active' })
    .whereNull('deleted_at')
    .first();
  assert.ok(staff, `Expected seeded ${role} for ${restaurantId}`);

  const token = jwt.sign({ id: staff.id, role: staff.role, restaurantId: staff.restaurant_id }, getJwtSecret());
  const sessionId = await createStaffSession({
    staffId: staff.id,
    token,
    req: { get: () => 'inventory test', ip: '127.0.0.1' },
  });
  sessionIds.push(sessionId);
  return token;
}

function api(token) {
  const authorized = (method, path) => request(app())[method](path).set('Authorization', `Bearer ${token}`);
  return {
    get: (path) => authorized('get', path),
    post: (path) => authorized('post', path),
    put: (path) => authorized('put', path),
    delete: (path) => authorized('delete', path),
  };
}

async function createIngredient(token, name, threshold = 0) {
  const response = await api(token).post('/api/admin/inventory/ingredients').send({
    name,
    unit: 'kg',
    low_stock_threshold: threshold,
  });
  assert.equal(response.status, 201);
  ingredientIds.push(response.body.data.id);
  return response.body.data;
}

test.after(async () => {
  if (ingredientIds.length) {
    await db('notifications').whereIn('reference_id', ingredientIds).where({ type: 'low_stock' }).delete();
    await db('stock_movements').whereIn('ingredient_id', ingredientIds).delete();
    await db('ingredients').whereIn('id', ingredientIds).delete();
  }
  if (sessionIds.length) await db('staff_sessions').whereIn('id', sessionIds).delete();
  await db.destroy();
});

test('inventory endpoints isolate ingredients and movements by restaurant', async () => {
  const tokenA = await tokenFor(restaurantA);
  const tokenB = await tokenFor(restaurantB);
  const ingredientA = await createIngredient(tokenA, `Tenant A ${randomUUID()}`);
  const ingredientB = await createIngredient(tokenB, `Tenant B ${randomUUID()}`);

  const listA = await api(tokenA).get('/api/admin/inventory/ingredients');
  assert.equal(listA.status, 200);
  assert.deepEqual(listA.body.data.map((ingredient) => ingredient.id), [ingredientA.id]);

  const foreignUpdate = await api(tokenA).put(`/api/admin/inventory/ingredients/${ingredientB.id}`).send({ name: 'Stolen ingredient' });
  assert.equal(foreignUpdate.status, 404);
  const foreignDelete = await api(tokenA).delete(`/api/admin/inventory/ingredients/${ingredientB.id}`);
  assert.equal(foreignDelete.status, 404);
  const foreignAdjustment = await api(tokenA).post(`/api/admin/inventory/ingredients/${ingredientB.id}/adjust`).send({
    type: 'purchase',
    qty_delta: 1,
  });
  assert.equal(foreignAdjustment.status, 404);
  const foreignMovements = await api(tokenA).get(`/api/admin/inventory/movements?ingredient_id=${ingredientB.id}`);
  assert.equal(foreignMovements.status, 200);
  assert.deepEqual(foreignMovements.body.data, []);
});

test('low-stock notifications are created once for each downward threshold crossing', async () => {
  const token = await tokenFor(restaurantA);
  const ingredient = await createIngredient(token, `Crossing ${randomUUID()}`, 5);
  const adjust = (type, qty_delta) => api(token)
    .post(`/api/admin/inventory/ingredients/${ingredient.id}/adjust`)
    .send({ type, qty_delta });

  assert.equal((await adjust('purchase', 10)).status, 201);
  assert.equal((await db('notifications').where({ reference_id: ingredient.id, type: 'low_stock' })).length, 0);
  assert.equal((await adjust('adjustment', -5)).status, 201);
  let notifications = await db('notifications').where({ reference_id: ingredient.id, type: 'low_stock' });
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].recipient_staff_id, (await db('staff').where({ restaurant_id: restaurantA, role: 'restaurant_admin' }).first()).id);
  assert.equal(notifications[0].channel, 'in_app');

  assert.equal((await adjust('waste', -1)).status, 201);
  notifications = await db('notifications').where({ reference_id: ingredient.id, type: 'low_stock' });
  assert.equal(notifications.length, 1);

  assert.equal((await adjust('purchase', 2)).status, 201);
  assert.equal((await adjust('waste', -1)).status, 201);
  notifications = await db('notifications').where({ reference_id: ingredient.id, type: 'low_stock' });
  assert.equal(notifications.length, 2);

  const history = await api(token).get(`/api/admin/inventory/movements?ingredient_id=${ingredient.id}`);
  assert.equal(history.status, 200);
  assert.equal(history.body.totalCount, 5);
});
