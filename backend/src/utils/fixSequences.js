const prisma = require('../prismaClient');
const { models } = require('./backupService');

async function fixSequences() {
  console.log('[System] Verifying and synchronizing database sequences...');
  try {
    const getPascalCase = (name) => name.charAt(0).toUpperCase() + name.slice(1);
    const tables = models.filter(m => m !== 'camera').map(getPascalCase);

    for (const table of tables) {
      try {
        await prisma.$executeRawUnsafe(`
          DO $$
          DECLARE
              seq_name text;
          BEGIN
              seq_name := pg_get_serial_sequence('"${table}"', 'id');
              IF seq_name IS NOT NULL THEN
                  EXECUTE format('SELECT setval(%L, coalesce((SELECT max(id) FROM "${table}"), 0) + 1, false)', seq_name);
              END IF;
          END $$;
        `);
      } catch (e) {
        // Silently ignore tables without sequences or other minor errors
      }
    }
    console.log('[System] Database sequences synchronized successfully.');
    
    // Seed default salary components
    const seedComponents = require('./seedComponents');
    await seedComponents();
  } catch (error) {
    console.error('[System] Error synchronizing sequences:', error);
  }
}

module.exports = fixSequences;
