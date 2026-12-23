const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, '..', '.pgdata');
const PORT = 5433;

async function main() {
  const { default: EmbeddedPostgres } = await import('embedded-postgres');

  // settings for our database
  const pg = new EmbeddedPostgres({
    databaseDir: DATA,
    user: 'app',
    password: 'app',
    port: PORT,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {},
  });

  // set up the data folder, only the first time
  if (!fs.existsSync(path.join(DATA, 'PG_VERSION'))) {
    await pg.initialise();
  }
  await pg.start();

  // create our two databases if they don't exist
  const client = pg.getPgClient();
  await client.connect();
  for (const name of ['servicedesk', 'servicedesk_test']) {
    const result = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (result.rowCount === 0) {
      await client.query(`CREATE DATABASE ${name}`);
    }
  }
  await client.end();

  console.log(`Database is running on port ${PORT}. Keep this window open.`);

  // Ctrl + C stops the database properly
  process.on('SIGINT', async () => {
    await pg.stop();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('Could not start the database:', err);
  process.exit(1);
});