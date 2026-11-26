import { db } from '../src/db';
import { resetDatabase } from '../src/resetDatabase';

async function reset() {
  await resetDatabase();
  await db.end();
}

reset().catch(async (e) => {
  console.error(e);
  await db.end();
  process.exit(1);
});
