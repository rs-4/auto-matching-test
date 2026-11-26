import fs from 'fs';
import path from 'path';
import { db } from './db';

async function runSqlFiles(directory: string) {
  for (const file of fs.readdirSync(directory).filter((name) => name.endsWith('.sql')).sort()) {
    await db.query(fs.readFileSync(path.join(directory, file), 'utf8'));
  }
}

export async function resetDatabase() {
  await db.query('drop schema public cascade');
  await db.query('create schema public');
  await runSqlFiles(path.join(__dirname, '..', 'migrations'));
  await runSqlFiles(path.join(__dirname, '..', 'seeds'));
}
