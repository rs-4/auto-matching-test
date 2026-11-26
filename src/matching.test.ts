// pg returns a `date` column as a JS Date at local midnight, and production
// runs on Paris time. Set before any Date is created.
process.env.TZ = "Europe/Paris";

import { describe, expect, it } from "vitest";
import { dayDiff, findMatch, groupBy, matchAll, mentions } from "./matching";
import type { InvoiceRow } from "./types/invoice";
import type { TransactionRow } from "./types/transaction";

// What pg gives back for transaction.date = '2026-03-29'
const pgDate = (isoDay: string) => {
  const [y, m, d] = isoDay.split("-").map(Number);
  return new Date(y, m - 1, d);
};

describe("matcher", () => {
  it("finds a supplier in a bank label on whole words only", () => {
    expect(mentions("PRLV SEPA SFR", " SFR ")).toBe(true);
    expect(mentions("VIR TRANSFERT SFRI SARL", "SFR")).toBe(false);
    expect(mentions("PRLV SEPA SAGE", "Sage SAS")).toBe(true);
    expect(mentions("VIR BUREAU VALLEE", "Bureau Vallée")).toBe(true);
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

describe("findMatch with labels", () => {
  it("does not take SFR for a label that says SFRI SARL", () => {
    const sfr = invoice({ id: "sfr", supplier_name: "SFR", due_date: pgDate("2026-05-12") });
    const sfri = invoice({ id: "sfri", supplier_name: "SFRI SARL", due_date: pgDate("2026-05-14") });
    const payment = transaction({ label: "VIR TRANSFERT SFRI SARL" });
    expect(findMatch(payment, [sfr, sfri])?.id).toBe("sfri");
  });

  it("gives no label bonus to an empty invoice number", () => {
    const sage = invoice({ id: "sage", supplier_name: "Sage SAS", due_date: pgDate("2026-05-13") });
    const qonto = invoice({ id: "qonto", supplier_name: "Qonto", invoice_number: "", due_date: pgDate("2026-05-30") });
    const payment = transaction({ label: "PRLV SEPA SAGE" });
    expect(findMatch(payment, [sage, qonto])?.id).toBe("sage");
  });

  it("still matches an invoice with no supplier name", () => {
    expect(findMatch(transaction(), [invoice({ supplier_name: null })])?.id).toBe("i1");
  });

  it("leaves two equally good invoices unmatched", () => {
    const a = invoice({ id: "a", supplier_name: "Bureau Vallée" });
    const b = invoice({ id: "b", supplier_name: "Lyreco France" });
    expect(findMatch(transaction({ label: "PRLV SEPA FACT 0512" }), [a, b])).toBeNull();
  });
});

describe("findMatch with invoice numbers", () => {
  it("prefers the invoice whose number is in the label over a closer due date", () => {
    const closer = invoice({ id: "closer", supplier_name: "Atlassian", invoice_number: "F-2026-00120" });
    const cited = invoice({
      id: "cited",
      supplier_name: "Atlassian",
      invoice_number: "F-2026-00134",
      due_date: pgDate("2026-06-01"),
    });
    const payment = transaction({ label: "CB ATLASSIAN F-2026-00134" });
    expect(findMatch(payment, [closer, cited])?.id).toBe("cited");
  });
});

describe("matchAll", () => {
  it("gives an invoice claimed by two transactions to neither", () => {
    const first = transaction({ id: "first" });
    const second = transaction({ id: "second" });
    expect(matchAll([first, second], [invoice()]).size).toBe(0);
  });

  it("gives a contested invoice to the only transaction that cites its number", () => {
    const cites = transaction({ id: "cites", label: "PRLV SEPA ACME A-1" });
    const other = transaction({ id: "other", label: "PRLV SEPA ACME" });
    expect(matchAll([other, cites], [invoice()]).get("cites")).toBe("i1");
  });

  it("matches a transaction once its rival invoice is taken by another one", () => {
    const acme = invoice({ id: "acme", supplier_name: "Acme" });
    const other = invoice({ id: "other", supplier_name: "Other" });
    const paysAcme = transaction({ id: "pays-acme", label: "VIR ACME" });
    const unclear = transaction({ id: "unclear", label: "PRLV SEPA" });
    const matches = matchAll([unclear, paysAcme], [acme, other]);
    expect(matches.get("pays-acme")).toBe("acme");
    expect(matches.get("unclear")).toBe("other");
  });
});

describe("groupBy", () => {
  it("groups items sharing the same key, in their original order", () => {
    const groups = groupBy(["apple", "avocado", "banana", "apricot"], (word) => word[0]);
    expect(groups.get("a")).toEqual(["apple", "avocado", "apricot"]);
    expect(groups.get("b")).toEqual(["banana"]);
  });

  it("returns an empty map for an empty list", () => {
    expect(groupBy([], (item) => item).size).toBe(0);
  });

  it("keeps keys of different values apart", () => {
    const groups = groupBy([24000, 24001, 24000], (cents) => cents);
    expect(groups.get(24000)).toHaveLength(2);
    expect(groups.get(24001)).toHaveLength(1);
  });
});
