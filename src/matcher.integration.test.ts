// runs the real job against the seed in pg
// and checks the matching rules on concrete seed rows the job got wrong.

import fs from "fs";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "./db";
import { runAutoMatching } from "./matcher";

const SIREN = "900997767";

async function resetDatabase() {
  await db.query("drop schema public cascade");
  await db.query("create schema public");
  for (const dir of ["migrations", "seeds"]) {
    const folder = path.join(__dirname, "..", dir);
    for (const file of fs.readdirSync(folder).filter((f) => f.endsWith(".sql")).sort()) {
      await db.query(fs.readFileSync(path.join(folder, file), "utf8"));
    }
  }
}

async function matchOf(transactionId: string): Promise<string | null> {
  const { rows } = await db.query(
    "select matched_invoice_id from transaction where id = $1",
    [transactionId],
  );
  return rows[0].matched_invoice_id;
}

const tx = (n: string, i = 1) => `e00000${n}-0000-4000-8000-00000000000${i}`;
const inv = (n: string, i = 1) => `f00000${n}-0000-4000-8000-00000000000${i}`;

beforeAll(async () => {
  await resetDatabase();
  await runAutoMatching(SIREN);
}, 180_000);

afterAll(async () => {
  await db.end();
});

describe("matching rules on seed examples", () => {
  it("does not match incoming money to a supplier invoice", async () => {
    expect(await matchOf(tx("09"))).toBeNull();
  });

  it("does not match an invoice that is already paid", async () => {
    expect(await matchOf(tx("08"))).toBeNull();
  });

  it("does not match a deleted invoice", async () => {
    expect(await matchOf(tx("10"))).toBeNull();
  });

  it("does not give an already matched invoice to a second transaction", async () => {
    expect(await matchOf(tx("05", 1))).toBe(inv("05"));
    expect(await matchOf(tx("05", 2))).toBeNull();
  });
});
