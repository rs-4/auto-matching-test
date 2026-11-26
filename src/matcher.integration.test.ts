// runs the real job against the seed in pg
// and checks the matching rules on concrete seed rows the job got wrong.

process.env.TZ = "Europe/Paris";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "./db";
import { runAutoMatching } from "./matcher";
import { resetDatabase } from "./resetDatabase";

const SIREN = "900997767";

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

  it("compares amounts exactly to the cent", async () => {
    expect(await matchOf(tx("03"))).toBe(inv("03"));
  });

  it("accepts a due date exactly 30 days later, across the DST change", async () => {
    expect(await matchOf(tx("07"))).toBe(inv("07"));
  });

  it("does not take SFR for a label that says SFRI SARL", async () => {
    expect(await matchOf(tx("04"))).not.toBe(inv("04", 1));
  });

  it("gives no label bonus to an empty invoice number", async () => {
    expect(await matchOf(tx("13", 2))).not.toBe(inv("13", 3));
  });

  it("still matches when the invoice has no supplier name", async () => {
    expect(await matchOf(tx("13", 1))).toBe(inv("13", 1));
  });

  it("leaves two equally good invoices unmatched", async () => {
    expect(await matchOf(tx("02"))).toBeNull();
  });

  it("does not give an already matched invoice to a second transaction", async () => {
    expect(await matchOf(tx("05", 1))).toBe(inv("05"));
    expect(await matchOf(tx("05", 2))).toBeNull();
  });
});
