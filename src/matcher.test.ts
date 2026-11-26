// pg returns a `date` column as a JS Date at local midnight, and production
// runs on Paris time. Set before any Date is created.
process.env.TZ = "Europe/Paris";

import { describe, expect, it } from "vitest";
import { dayDiff, normalizeLabel } from "./matcher";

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
