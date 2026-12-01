import db from '../connection.js';

export const MIGRATION_ID = '021_self_signup_staff_creator';

export async function up() {
  const [rows] = await db.raw(`
    SELECT COUNT(*) AS count
    FROM information_schema.table_constraints
    WHERE table_schema = DATABASE()
      AND table_name = 'staff'
      AND constraint_name = 'chk_staff_created_by'
  `);

  if (Number(rows[0]?.count || 0) > 0) {
    await db.raw('ALTER TABLE `staff` DROP CONSTRAINT `chk_staff_created_by`');
  }

  await db.raw(`
    ALTER TABLE \`staff\`
    ADD CONSTRAINT \`chk_staff_created_by\`
    CHECK (
      (\`created_by_staff_id\` IS NULL AND \`created_by_platform_admin_id\` IS NULL)
      OR (\`created_by_staff_id\` IS NOT NULL AND \`created_by_platform_admin_id\` IS NULL)
      OR (\`created_by_staff_id\` IS NULL AND \`created_by_platform_admin_id\` IS NOT NULL)
    )
  `);
}
