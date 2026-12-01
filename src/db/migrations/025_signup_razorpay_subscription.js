import db from '../connection.js';

export const MIGRATION_ID = '025_signup_razorpay_subscription';

export async function up() {
  if (!(await db.schema.hasColumn('pending_signups', 'provider_subscription_id'))) {
    await db.schema.alterTable('pending_signups', (table) => {
      table.string('provider_subscription_id', 150).nullable();
    });
  }

  if (!(await db.schema.hasColumn('pending_signups', 'provider_trial_end'))) {
    await db.schema.alterTable('pending_signups', (table) => {
      table.dateTime('provider_trial_end').nullable();
    });
  }
}
