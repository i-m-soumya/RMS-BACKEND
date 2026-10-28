import db from '../connection.js';

export const MIGRATION_ID = '017_menu_item_availability_reason';

export async function up() {
  if (!(await db.schema.hasTable('menu_item_availability_log'))) {
    await db.schema.createTable('menu_item_availability_log', (table) => {
      table.string('id', 36).primary();
      table.string('menu_item_id', 36).notNullable();
      table.string('restaurant_id', 36).notNullable();
      table.string('changed_by_staff_id', 36).nullable();
      table.string('changed_by_role', 32).notNullable();
      table.string('trigger_type', 32).notNullable();
      table.boolean('previous_value').notNullable();
      table.boolean('new_value').notNullable();
      table.string('reason', 255).nullable();
      table.string('order_item_id', 36).nullable();
      table.dateTime('created_at').notNullable().defaultTo(db.fn.now());

      table.index(['restaurant_id', 'created_at'], 'idx_menu_availability_restaurant_created');
      table.index(['menu_item_id', 'created_at'], 'idx_menu_availability_item_created');
      table.index(['order_item_id'], 'idx_menu_availability_order_item');
      table.foreign('menu_item_id').references('id').inTable('menu_items').onDelete('CASCADE');
      table.foreign('restaurant_id').references('id').inTable('restaurants').onDelete('CASCADE');
      table.foreign('changed_by_staff_id').references('id').inTable('staff').onDelete('SET NULL');
      table.foreign('order_item_id').references('id').inTable('order_items').onDelete('SET NULL');
    });
    return;
  }

  if (await db.schema.hasColumn('menu_item_availability_log', 'reason')) return;

  await db.schema.alterTable('menu_item_availability_log', (table) => {
    table.string('reason', 255).nullable().after('new_value');
  });
}