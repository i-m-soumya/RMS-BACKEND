import db from '../connection.js';

export const MIGRATION_ID = '024_guided_setup_state';

export async function up() {
  if (!(await db.schema.hasTable('onboarding_state'))) {
    await db.schema.createTable('onboarding_state', (table) => {
      table.string('restaurant_id', 36).primary();
      table.string('owner_staff_id', 36).notNullable();
      table.string('current_step_key', 40).notNullable().defaultTo('profile');
      table.boolean('wizard_dismissed').notNullable().defaultTo(false);
      table.boolean('wizard_replaying').notNullable().defaultTo(false);
      table.boolean('checklist_dismissed').notNullable().defaultTo(false);
      table.dateTime('completed_at').nullable();
      table.dateTime('tour_completed_at').nullable();
      table.dateTime('created_at').notNullable().defaultTo(db.fn.now());
      table.dateTime('updated_at').notNullable().defaultTo(db.fn.now());
      table.foreign('restaurant_id', 'fk_onboarding_state_restaurant').references('id').inTable('restaurants').onDelete('CASCADE');
      table.foreign('owner_staff_id', 'fk_onboarding_state_owner').references('id').inTable('staff').onDelete('CASCADE');
    });
  } else if (!(await db.schema.hasColumn('onboarding_state', 'wizard_replaying'))) {
    await db.schema.alterTable('onboarding_state', (table) => {
      table.boolean('wizard_replaying').notNullable().defaultTo(false);
    });
  }
}
