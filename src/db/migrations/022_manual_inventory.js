import db from '../connection.js';

export const MIGRATION_ID = '022_manual_inventory';

export async function up() {
  if (!(await db.schema.hasTable('ingredients'))) {
    await db.raw(`
      CREATE TABLE ingredients (
        id CHAR(36) NOT NULL,
        restaurant_id CHAR(36) NOT NULL,
        name VARCHAR(150) NOT NULL,
        unit ENUM('g', 'kg', 'ml', 'l', 'pcs') NOT NULL,
        current_qty DECIMAL(12,3) NOT NULL DEFAULT 0.000,
        low_stock_threshold DECIMAL(12,3) NOT NULL DEFAULT 0.000,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        deleted_at DATETIME NULL,
        name_restaurant_active VARCHAR(220)
          GENERATED ALWAYS AS (CASE WHEN deleted_at IS NULL THEN CONCAT(restaurant_id, '||', name) ELSE NULL END) STORED,
        PRIMARY KEY (id),
        UNIQUE KEY uq_ingredients_name_active (name_restaurant_active),
        KEY idx_ingredients_restaurant_active (restaurant_id, is_active, deleted_at),
        CONSTRAINT fk_ingredients_restaurant FOREIGN KEY (restaurant_id) REFERENCES restaurants(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
  }

  if (!(await db.schema.hasTable('stock_movements'))) {
    await db.raw(`
      CREATE TABLE stock_movements (
        id CHAR(36) NOT NULL,
        restaurant_id CHAR(36) NOT NULL,
        ingredient_id CHAR(36) NOT NULL,
        type ENUM('purchase', 'adjustment', 'waste') NOT NULL,
        qty_delta DECIMAL(12,3) NOT NULL,
        note TEXT NULL,
        staff_id CHAR(36) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_stock_movements_restaurant_created (restaurant_id, created_at),
        KEY idx_stock_movements_ingredient_created (ingredient_id, created_at),
        CONSTRAINT fk_stock_movements_restaurant FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
        CONSTRAINT fk_stock_movements_ingredient FOREIGN KEY (ingredient_id) REFERENCES ingredients(id) ON DELETE RESTRICT,
        CONSTRAINT fk_stock_movements_staff FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
  }

  await db.raw(`
    ALTER TABLE notifications
      DROP CHECK chk_notifications_type,
      ADD CONSTRAINT chk_notifications_type CHECK (type IN (
        'order_new', 'order_confirmed', 'order_rejected', 'order_preparing', 'order_ready',
        'order_served', 'order_item_rejected', 'bill_requested', 'bill_generated',
        'session_opened', 'session_closed', 'item_out_of_stock', 'item_back_in_stock',
        'staff_kicked', 'staff_revoked', 'change_request_raised', 'change_request_approved',
        'change_request_rejected', 'low_stock'
      ))
  `);
}
