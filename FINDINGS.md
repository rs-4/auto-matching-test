# Findings

I read the code against the README, ran it on the seed, then checked the matches it wrote with a
few SQL queries. I also recomputed in SQL what should have matched, to find missed matches too.
Numbers below are from the original code on company 900997767.

Security first, then wrong matches, then missed matches, then the rest.

## 1. SQL injection

All queries are built with string interpolation. Not exploitable today since the SIREN is
hardcoded, but `' or 1=1 --` already returns every company.

## 2. Paid, cancelled, deleted or already matched invoices

No filter on the invoice side. 150 transactions matched to paid invoices, 29 to cancelled ones,
11 to deleted ones, and 13 invoices matched twice. That's wrong accounting the customer won't see.

## 3. Ties are picked at random

When two invoices score the same, the first row wins. 57 transactions got a different invoice
between a run in Paris time and one in UTC. These look exactly like correct matches.

## 4. Label matching

`includes` matches substrings ("SFRI SARL" contains "sfr"), and an empty invoice number matches
every label. A cited invoice number also counts the same as a supplier name. So the job picks
the wrong invoice, e.g. SFR for a payment to SFRI SARL.

## 5. Wrong transactions

`Math.abs` ignores the direction, and status and deletion are not checked: incoming transfers,
deleted and pending transactions all got matched. A client paying us ends up marking a supplier
invoice as paid.

## 6. Existing matches are overwritten

Every transaction is reprocessed, so a manual match can be replaced. Running the job twice also
gave different results.

## 7. Errors are swallowed

A null supplier name throws, gets caught and the transaction is skipped. Invoices without a due
date and transactions with a missing account are dropped silently. The summary counts rows that
were never eligible.

## 8. Timezone

Transaction dates come back at local midnight and due dates are parsed at UTC midnight. In Paris
a same-day due date counts as -1 day, so the window edges are off by one.

## 9. Floats

Amounts are `real` and compared with `===`. `512.83 + 102.57 !== 615.40`, about 120 matches missed.

## 10. No transaction or lock

A crash leaves a half-applied run, and two runs at once can take the same invoice.

## 11. Performance

All invoices are reloaded for every transaction: about 35 s for 1,200 transactions.

## 12. Minor

- Unknown SIREN crashes on `company.id`.
- The existing tests don't test matching.
- `package-lock.json` lists no `@rolldown/binding-*` package (npm bug 4828), so tests don't start
  after `npm ci` on Apple Silicon. I worked around it with
  `npm i --no-save @rolldown/binding-darwin-arm64@1.2.12`; the lockfile should be regenerated.

## Result

381 of 983 eligible transactions matched, in under a second, same result on every run. 528 of
them have no invoice at the right amount and dates, so it's about 84% of what can be matched.
The rest is ambiguous and left alone.

## Notes

Left undone: partial payments, one payment for several invoices, credit notes. No foreign keys
yet because the seed has orphan rows. In production the migration should be done in steps
instead of rewriting the tables.

I didn't add Zod. Rows are filtered in SQL and nullable fields are handled where they're used,
which is enough for two tables. If more sources feed this job I'd parse rows with Zod at the
boundary so bad data gets rejected with a reason instead of crashing.

Questions for product:
- Should pending invoices be matched? Pending bank transactions?
- What do we do with several debits for one invoice?
- Should ambiguous cases be suggested to the customer?
- Can the job ever change a manual match?

Next:
- Save how each match was made (rule, score, run) to be able to undo a bad run.
- Show ambiguous cases as suggestions.
- Track matched / ambiguous / no candidate per run and alert on drops.
- Use the `reference` column, which often has the invoice number.
