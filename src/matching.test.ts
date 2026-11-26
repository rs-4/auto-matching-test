// pg returns a `date` column as a JS Date at local midnight, and production
// runs on Paris time. Set before any Date is created.
process.env.TZ = "Europe/Paris";

import { describe, expect, it } from "vitest";
import { dayDiff, findMatch, normalizeLabel, type InvoiceRow, type TransactionRow } from "./matching";

// What pg gives back for transaction.date = '2026-03-29'
const pgDate = (isoDay: string) => {
  const [y, m, d] = isoDay.split("-").map(Number);
  return new Date(y, m - 1, d);
};

describe("matcher", () => {
  it("normalizes labels", () => {
    expect(normalizeLabel(" SFR ")).toBe("sfr");
  });

  it("computes the difference in days", () => {
    expect(dayDiff("2026-01-31", "2026-01-01")).toBe(30);
  });
});

describe("dayDiff with the types the job really passes", () => {
  it("counts a due date 30 days later as -30 across the DST change", () => {
    expect(dayDiff(pgDate("2026-03-29"), "2026-04-28")).toBe(-30);
  });

  it("counts a due date 4 days earlier as 4, so it falls outside the window", () => {
    expect(dayDiff(pgDate("2026-05-12"), "2026-05-08")).toBe(4);
  });

  it("counts the same day as 0", () => {
    expect(dayDiff(pgDate("2026-07-06"), "2026-07-06")).toBe(0);
  });
});

const transaction = (overrides: Partial<TransactionRow> = {}): TransactionRow => ({
  id: "t1",
  amount_cents: -24000,
  label: "PRLV SEPA",
  date: pgDate("2026-05-12"),
  ...overrides,
});

const invoice = (overrides: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id: "i1",
  supplier_name: "Acme",
  invoice_number: "A-1",
  total_cents: 24000,
  due_date: pgDate("2026-05-15"),
  ...overrides,
});

describe("findMatch", () => {
  it("matches the only invoice with the same amount in the window", () => {
    expect(findMatch(transaction(), [invoice()])?.id).toBe("i1");
  });

  it("does not match an amount that differs by one cent", () => {
    expect(findMatch(transaction(), [invoice({ total_cents: 24001 })])).toBeNull();
  });

  it("accepts a due date 3 days before or 30 days after the transaction", () => {
    expect(findMatch(transaction(), [invoice({ due_date: pgDate("2026-05-09") })])).not.toBeNull();
    expect(findMatch(transaction(), [invoice({ due_date: pgDate("2026-06-11") })])).not.toBeNull();
  });

  it("rejects a due date one day outside the window", () => {
    expect(findMatch(transaction(), [invoice({ due_date: pgDate("2026-05-08") })])).toBeNull();
    expect(findMatch(transaction(), [invoice({ due_date: pgDate("2026-06-12") })])).toBeNull();
  });

  it("prefers the invoice due closest to the payment", () => {
    const far = invoice({ id: "far", due_date: pgDate("2026-06-05") });
    const close = invoice({ id: "close", due_date: pgDate("2026-05-13") });
    expect(findMatch(transaction(), [far, close])?.id).toBe("close");
  });
});
