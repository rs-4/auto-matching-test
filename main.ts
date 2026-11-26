import { db } from './src/db';
import { runAutoMatching } from './src/matcher';

async function main() {
  const { matched, eligible } = await runAutoMatching('900997767');
  console.log(`Matched ${matched} of ${eligible} eligible transactions`);
  await db.end();
}

main().catch(async (e) => {
  console.error(e);
  await db.end();
  process.exit(1);
});
