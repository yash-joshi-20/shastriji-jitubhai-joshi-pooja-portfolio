const path = require('path');
const { DbStore, loadLocalEnv } = require('../db-store');

/**
 * Idempotent Supabase PostgreSQL seed/sync CLI script.
 * Reads DATABASE_URL from .env / .env.local or process.env,
 * ensures tables exist, and inserts only missing pooja_services IDs
 * and shastriji_profile (ON CONFLICT DO NOTHING) so live admin edits
 * are never overwritten.
 */
async function main() {
  const rootDir = path.resolve(__dirname, '..');
  loadLocalEnv(rootDir);

  if (!(process.env.DATABASE_URL || '').trim()) {
    console.error('Error: DATABASE_URL is not set in .env or environment.');
    process.exit(1);
  }

  const dataDir = path.join(rootDir, 'data');
  const dbStore = new DbStore({
    dataDir,
    servicesFile: path.join(dataDir, 'services.json'),
    profileFile: path.join(dataDir, 'profile.json'),
    uploadsDir: path.join(rootDir, 'assets', 'uploads')
  });

  try {
    await dbStore.init();
    if (!dbStore.isPostgresActive()) {
      throw new Error('Could not connect to PostgreSQL using DATABASE_URL.');
    }

    const summary = await dbStore.seedMissingDefaults();
    console.log('Seed complete:', {
      insertedServices: summary.insertedServices,
      skippedServices: summary.skippedServices,
      insertedProfile: summary.insertedProfile,
      pooja_services_count: summary.servicesCount,
      shastriji_profile_count: summary.profileCount
    });
  } finally {
    await dbStore.close();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
