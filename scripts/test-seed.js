import bcrypt from 'bcrypt';
import db from '../src/db/connection.js';

if (
  process.env.NODE_ENV !== 'test'
  || process.env.DB_HOST !== '127.0.0.1'
  || process.env.DB_PORT !== '3307'
  || process.env.DB_NAME !== 'rms_test'
) {
  throw new Error('Refusing to seed outside the disposable localhost rms_test database.');
}

const ids = {
  platformAdmin: 'e84eff68-3977-402c-aacb-a2f0f2062aa5',
  restaurantA: '00000000-0000-4000-8000-000000000002',
  restaurantB: '00000000-0000-4000-8000-000000000003',
  adminA: '00000000-0000-4000-8000-000000000011',
  waiterA: '00000000-0000-4000-8000-000000000012',
  chefA: '00000000-0000-4000-8000-000000000013',
  adminB: '00000000-0000-4000-8000-000000000014',
  waiterB: '00000000-0000-4000-8000-000000000015',
  chefB: '00000000-0000-4000-8000-000000000016',
  floorA: '00000000-0000-4000-8000-000000000021',
  floorB: '00000000-0000-4000-8000-000000000022',
  tableA: '00000000-0000-4000-8000-000000000031',
  tableB: '00000000-0000-4000-8000-000000000032',
  categoryA: '00000000-0000-4000-8000-000000000041',
  categoryB: '00000000-0000-4000-8000-000000000042',
  categoryItemA: '00000000-0000-4000-8000-000000000043',
  categoryItemB: '00000000-0000-4000-8000-000000000044',
  itemA: '00000000-0000-4000-8000-000000000051',
  itemB: '00000000-0000-4000-8000-000000000052',
  customer: '00000000-0000-4000-8000-000000000061',
  sessionA: '00000000-0000-4000-8000-000000000062',
  orderA: '00000000-0000-4000-8000-000000000063',
  orderAItem: '00000000-0000-4000-8000-000000000064',
  orderA2: '00000000-0000-4000-8000-000000000065',
  orderA2Item: '00000000-0000-4000-8000-000000000066',
  rejectedSessionB: '00000000-0000-4000-8000-000000000067',
  rejectedOrderB: '00000000-0000-4000-8000-000000000068',
  rejectedOrderBItem: '00000000-0000-4000-8000-000000000069',
  taxConfigA: '00000000-0000-4000-8000-000000000071',
  taxConfigB: '00000000-0000-4000-8000-000000000072',
  invoiceSequenceA: '00000000-0000-4000-8000-000000000073',
  invoiceSequenceB: '00000000-0000-4000-8000-000000000074',
};

const passwordHash = await bcrypt.hash('TestPass123!', 10);
const now = new Date();

async function resetTestData() {
  const [rows] = await db.raw('SHOW TABLES');
  const tableNames = rows.map((row) => Object.values(row)[0]).filter((name) => name !== 'schema_migrations');
  await db.raw('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const tableName of tableNames) {
      await db.raw('TRUNCATE TABLE ??', [tableName]);
    }
  } finally {
    await db.raw('SET FOREIGN_KEY_CHECKS = 1');
  }
}

function getFinancialYear(date = new Date()) {
  const year = date.getFullYear();
  const startYear = date.getMonth() >= 3 ? year : year - 1;
  return `${String(startYear).slice(-2)}-${String(startYear + 1).slice(-2)}`;
}

try {
  await resetTestData();
  await db.transaction(async (trx) => {
    await trx('platform_admins').insert({
      id: ids.platformAdmin,
      name: 'Test Platform Admin',
      email: 'platform.admin@test.example',
      password_hash: passwordHash,
      is_active: 1,
      created_at: now,
      updated_at: now,
    });

    await trx('restaurants').insert([
      {
        id: ids.restaurantA,
        name: 'Test Restaurant A',
        legal_name: 'Test Restaurant A Ltd',
        gst_registered: 1,
        gstin: '27ABCDE1234F1Z5',
        slug: 'test-restaurant-a',
        contact_email: 'restaurant-a@test.example',
        address: '1 Test Street',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411001',
        country: 'India',
        timezone: 'Asia/Kolkata',
        currency: 'INR',
        status: 'active',
        onboarded_by: ids.platformAdmin,
        table_count: 1,
        created_at: now,
        updated_at: now,
      },
      {
        id: ids.restaurantB,
        name: 'Test Restaurant B',
        legal_name: 'Test Restaurant B Ltd',
        slug: 'test-restaurant-b',
        contact_email: 'restaurant-b@test.example',
        address: '2 Test Street',
        city: 'Mumbai',
        state: 'Maharashtra',
        pincode: '400001',
        country: 'India',
        timezone: 'Asia/Kolkata',
        currency: 'INR',
        status: 'active',
        onboarded_by: ids.platformAdmin,
        table_count: 1,
        created_at: now,
        updated_at: now,
      },
    ]);

    await trx('staff').insert([
      { id: ids.adminA, restaurant_id: ids.restaurantA, name: 'Restaurant Admin A', email: 'admin.a@test.example', password_hash: passwordHash, role: 'restaurant_admin', access: 'active', created_by_platform_admin_id: ids.platformAdmin, created_by_staff_id: null, created_at: now, updated_at: now },
      { id: ids.waiterA, restaurant_id: ids.restaurantA, name: 'Waiter A', email: 'waiter.a@test.example', password_hash: passwordHash, role: 'waiter', access: 'active', created_by_platform_admin_id: ids.platformAdmin, created_by_staff_id: null, created_at: now, updated_at: now },
      { id: ids.chefA, restaurant_id: ids.restaurantA, name: 'Chef A', email: 'chef.a@test.example', password_hash: passwordHash, role: 'chef', access: 'active', created_by_platform_admin_id: ids.platformAdmin, created_by_staff_id: null, created_at: now, updated_at: now },
      { id: ids.adminB, restaurant_id: ids.restaurantB, name: 'Restaurant Admin B', email: 'admin.b@test.example', password_hash: passwordHash, role: 'restaurant_admin', access: 'active', created_by_platform_admin_id: ids.platformAdmin, created_by_staff_id: null, created_at: now, updated_at: now },
      { id: ids.waiterB, restaurant_id: ids.restaurantB, name: 'Waiter B', email: 'waiter.b@test.example', password_hash: passwordHash, role: 'waiter', access: 'active', created_by_platform_admin_id: ids.platformAdmin, created_by_staff_id: null, created_at: now, updated_at: now },
      { id: ids.chefB, restaurant_id: ids.restaurantB, name: 'Chef B', email: 'chef.b@test.example', password_hash: passwordHash, role: 'chef', access: 'active', created_by_platform_admin_id: ids.platformAdmin, created_by_staff_id: null, created_at: now, updated_at: now },
    ]);

    await trx('floors').insert([
      { id: ids.floorA, restaurant_id: ids.restaurantA, name: 'Main Floor', display_order: 1, is_active: 1, created_at: now, updated_at: now },
      { id: ids.floorB, restaurant_id: ids.restaurantB, name: 'Main Floor', display_order: 1, is_active: 1, created_at: now, updated_at: now },
    ]);

    await trx('tables').insert([
      { id: ids.tableA, restaurant_id: ids.restaurantA, floor_id: ids.floorA, name: 'Table 1', table_number: '1', capacity: 4, seating_capacity: 4, status: 'available', is_active: 1, created_at: now, updated_at: now },
      { id: ids.tableB, restaurant_id: ids.restaurantB, floor_id: ids.floorB, name: 'Table 1', table_number: '1', capacity: 4, seating_capacity: 4, status: 'available', is_active: 1, created_at: now, updated_at: now },
    ]);

    await trx('menu_categories').insert([
      { id: ids.categoryA, restaurant_id: ids.restaurantA, name: 'Test Menu A', display_order: 1, is_active: 1, created_at: now, updated_at: now },
      { id: ids.categoryB, restaurant_id: ids.restaurantB, name: 'Test Menu B', display_order: 1, is_active: 1, created_at: now, updated_at: now },
    ]);

    await trx('menu_items').insert([
      { id: ids.itemA, restaurant_id: ids.restaurantA, name: 'Test Item A', description: 'Disposable smoke-test item', price: 100, mrp: 100, item_type: 'regular', dietary_type: 'veg', is_available: 1, created_at: now, updated_at: now },
      { id: ids.itemB, restaurant_id: ids.restaurantB, name: 'Test Item B', description: 'Disposable smoke-test item', price: 125, mrp: 125, item_type: 'regular', dietary_type: 'veg', is_available: 1, created_at: now, updated_at: now },
    ]);

    await trx('menu_item_categories').insert([
      { id: ids.categoryItemA, menu_item_id: ids.itemA, category_id: ids.categoryA, restaurant_id: ids.restaurantA, display_order: 1, is_primary_category: 1, is_active: 1, created_at: now },
      { id: ids.categoryItemB, menu_item_id: ids.itemB, category_id: ids.categoryB, restaurant_id: ids.restaurantB, display_order: 1, is_primary_category: 1, is_active: 1, created_at: now },
    ]);

    await trx('customers').insert({
      id: ids.customer,
      name: 'Test Customer',
      email: 'customer@test.example',
      is_registered: 0,
      created_at: now,
      updated_at: now,
    });

    await trx('sessions').insert({
      id: ids.sessionA,
      restaurant_id: ids.restaurantA,
      table_id: ids.tableA,
      opened_by_staff_id: ids.waiterA,
      opened_by_customer_id: null,
      join_code: '6101',
      status: 'active',
      created_at: now,
      updated_at: now,
    });

    await trx('orders').insert([
      { id: ids.orderA, restaurant_id: ids.restaurantA, session_id: ids.sessionA, customer_id: ids.customer, placed_by: 'waiter', placed_by_staff_id: ids.waiterA, status: 'confirmed', table_label: '1', is_direct_order: 1, created_at: now, updated_at: now },
      { id: ids.orderA2, restaurant_id: ids.restaurantA, session_id: ids.sessionA, customer_id: ids.customer, placed_by: 'waiter', placed_by_staff_id: ids.waiterA, status: 'confirmed', table_label: '1', is_direct_order: 1, created_at: now, updated_at: now },
    ]);

    await trx('order_items').insert([
      { id: ids.orderAItem, order_id: ids.orderA, menu_item_id: ids.itemA, item_name_snapshot: 'Test Item A', mrp_snapshot: 100, unit_price_snapshot: 100, quantity: 1, status: 'confirmed', subtotal: 100, created_at: now, updated_at: now },
      { id: ids.orderA2Item, order_id: ids.orderA2, menu_item_id: ids.itemA, item_name_snapshot: 'Test Item A', mrp_snapshot: 100, unit_price_snapshot: 100, quantity: 1, status: 'confirmed', subtotal: 100, created_at: now, updated_at: now },
    ]);

    await trx('restaurant_tax_config').insert([
      { id: ids.taxConfigA, restaurant_id: ids.restaurantA, gst_rate: 5, cgst_rate: 2.5, sgst_rate: 2.5, igst_rate: 0, show_on_bill: 1, updated_by_platform_admin_id: ids.platformAdmin, created_at: now, updated_at: now },
      { id: ids.taxConfigB, restaurant_id: ids.restaurantB, gst_rate: 5, cgst_rate: 2.5, sgst_rate: 2.5, igst_rate: 0, show_on_bill: 1, updated_by_platform_admin_id: ids.platformAdmin, created_at: now, updated_at: now },
    ]);

    await trx('operating_hours').insert(
      [ids.restaurantA, ids.restaurantB].flatMap((restaurantId) => Array.from({ length: 7 }, (_, day) => ({
        id: `00000000-0000-4000-8000-${restaurantId === ids.restaurantA ? '00000000008' : '00000000009'}${day}`,
        restaurant_id: restaurantId,
        day_of_week: day,
        shift_label: 'Regular',
        open_time: '09:00:00',
        close_time: '23:00:00',
        is_closed: 0,
        created_at: now,
        updated_at: now,
      }))),
    );

    await trx('invoice_sequences').insert([
      { id: ids.invoiceSequenceA, restaurant_id: ids.restaurantA, financial_year: getFinancialYear(now), last_sequence_number: 0, created_at: now, updated_at: now },
      { id: ids.invoiceSequenceB, restaurant_id: ids.restaurantB, financial_year: getFinancialYear(now), last_sequence_number: 0, created_at: now, updated_at: now },
    ]);

    await trx('sessions').insert({
      id: ids.rejectedSessionB,
      restaurant_id: ids.restaurantB,
      table_id: ids.tableB,
      opened_by_staff_id: ids.adminB,
      join_code: '6102',
      status: 'active',
      created_at: now,
      updated_at: now,
    });

    await trx('orders').insert({
      id: ids.rejectedOrderB,
      restaurant_id: ids.restaurantB,
      session_id: ids.rejectedSessionB,
      customer_id: ids.customer,
      placed_by: 'waiter',
      placed_by_staff_id: ids.adminB,
      status: 'served',
      table_label: '1',
      is_direct_order: 1,
      served_at: now,
      created_at: now,
      updated_at: now,
    });

    await trx('order_items').insert({
      id: ids.rejectedOrderBItem,
      order_id: ids.rejectedOrderB,
      menu_item_id: ids.itemB,
      item_name_snapshot: 'Test Item B',
      mrp_snapshot: 125,
      unit_price_snapshot: 125,
      quantity: 1,
      status: 'rejected',
      rejection_reason: 'Disposable rejected-item fixture',
      subtotal: 125,
      created_at: now,
      updated_at: now,
    });

    await trx('pending_signups').insert({
      token: 'ab'.repeat(32),
      owner_name: 'Test Signup Owner',
      restaurant_name: 'Test Signup Restaurant',
      email: 'signup-in-progress@test.example',
      mobile: '9000000001',
      consent_at: now,
      policy_version: 'test-v1',
      step: 'email_otp',
      created_at: now,
      expires_at: new Date(now.getTime() + 24 * 60 * 60 * 1000),
    });
  });
  console.log('Seeded deterministic tenant, GST, operating-hour, invoice, rejected-item, signup, and menu fixtures.');
} finally {
  await db.destroy();
}
