import db from '../connection.js';

export const MIGRATION_ID = '018_menu_addon_map_reference';

export async function ensureMenuAddonsTable() {
  if (await db.schema.hasTable('menu_addons')) return;
  await db.raw(`
    CREATE TABLE menu_addons (
      id CHAR(36) NOT NULL,
      restaurant_id CHAR(36) NOT NULL,
      name VARCHAR(100) NOT NULL,
      price DECIMAL(10,2) NOT NULL DEFAULT 0.00,
      addon_group_id CHAR(36) NULL,
      is_available TINYINT(1) NOT NULL DEFAULT 1,
      display_order SMALLINT NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      deleted_at DATETIME NULL,
      name_restaurant_active VARCHAR(220)
        GENERATED ALWAYS AS (CASE WHEN deleted_at IS NULL THEN CONCAT(restaurant_id, '||', name) ELSE NULL END) STORED,
      PRIMARY KEY (id),
      UNIQUE KEY idx_menu_addons_name_active (name_restaurant_active),
      KEY idx_menu_addons_restaurant (restaurant_id, is_available, deleted_at),
      CONSTRAINT fk_menu_addons_restaurant FOREIGN KEY (restaurant_id) REFERENCES restaurants(id),
      CONSTRAINT chk_menu_addons_price CHECK (price >= 0)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

export async function up() {
  await ensureMenuAddonsTable();
  const [foreignKey] = await db('information_schema.KEY_COLUMN_USAGE')
    .where({ TABLE_SCHEMA: db.client.database(), TABLE_NAME: 'menu_item_addon_map', CONSTRAINT_NAME: 'fk_addon_map_addon' })
    .select('REFERENCED_TABLE_NAME');
  if (!foreignKey || foreignKey.REFERENCED_TABLE_NAME === 'menu_addons') return;
  await db.raw(`
    INSERT INTO menu_addons (id, restaurant_id, name, price, is_available, display_order, created_at, updated_at, deleted_at)
    SELECT item.id, item.restaurant_id, item.name, item.price, item.is_available, item.display_order, item.created_at, item.updated_at, item.deleted_at
    FROM menu_items item
    WHERE item.item_type = 'addon_only'
      AND NOT EXISTS (SELECT 1 FROM menu_addons addon WHERE addon.id = item.id)
  `);
  if (foreignKey) await db.schema.alterTable('menu_item_addon_map', (table) => table.dropForeign('addon_id', 'fk_addon_map_addon'));
  await db.schema.alterTable('menu_item_addon_map', (table) => table.foreign('addon_id', 'fk_addon_map_addon').references('id').inTable('menu_addons').onDelete('RESTRICT'));
}