import db from '../connection.js';

export const MIGRATION_ID = '023_subscription_trial_details';

export async function up() {
  if (!(await db.schema.hasColumn('subscriptions', 'trial_start'))) {
    await db.schema.alterTable('subscriptions', (table) => {
      table.dateTime('trial_start').nullable();
    });
    await db('subscriptions').whereNull('trial_start').update({ trial_start: db.ref('created_at') });
    await db.raw('ALTER TABLE subscriptions MODIFY trial_start DATETIME NOT NULL');
  }

  if (!(await db.schema.hasColumn('subscriptions', 'price_after_trial'))) {
    await db.schema.alterTable('subscriptions', (table) => {
      table.decimal('price_after_trial', 12, 2).nullable();
    });
    await db('subscriptions').whereNull('price_after_trial').update({ price_after_trial: db.ref('standard_price') });
    await db.raw('ALTER TABLE subscriptions MODIFY price_after_trial DECIMAL(12,2) NOT NULL');
  }

  await db.raw(`
    ALTER TABLE subscriptions
      MODIFY status ENUM('trial', 'active', 'past_due', 'cancelled', 'suspended') NOT NULL
  `);

  if (!(await db.schema.hasTable('subscription_payments'))) {
    await db.schema.createTable('subscription_payments', (table) => {
      table.string('id', 36).primary();
      table.string('subscription_id', 36).notNullable();
      table.decimal('amount', 12, 2).notNullable();
      table.string('status', 24).notNullable();
      table.string('provider_payment_id', 150).nullable();
      table.dateTime('paid_at').nullable();
      table.dateTime('created_at').notNullable().defaultTo(db.fn.now());
      table.dateTime('updated_at').notNullable().defaultTo(db.fn.now());
      table.foreign('subscription_id', 'fk_subscription_payments_subscription')
        .references('id').inTable('subscriptions').onDelete('CASCADE');
      table.index(['subscription_id', 'created_at'], 'idx_subscription_payments_subscription_created');
    });
  }
}
