import type { PoolClient } from "pg";
import { db } from "./db";
import { matchAll } from "./matching";
import type { InvoiceRow } from "./types/invoice";
import type { MatchingSummary } from "./types/matching";
import type { TransactionRow } from "./types/transaction";

async function loadTransactions(client: PoolClient, companyId: string) {
  const { rows } = await client.query<TransactionRow>(
    `select transaction.id, transaction.label, transaction.date,
            round(transaction.amount * 100)::bigint as amount_cents
     from transaction
     join account on account.id = transaction.account_id
     where account.company_id = $1
       and transaction.amount < 0
       and transaction.status = 'Booked'
       and transaction.deleted_at is null
       and transaction.matched_invoice_id is null`,
    [companyId],
  );
  return rows;
}

async function loadInvoices(client: PoolClient, companyId: string) {
  const { rows } = await client.query<InvoiceRow>(
    `select id, supplier_name, invoice_number, due_date,
            round((tax_free_total + vat_amount) * 100)::bigint as total_cents
     from buying_invoice
     where company_id = $1
       and deleted_at is null
       and due_date is not null
       and invoice_status in ('Pending', 'ToPay')
       and not exists (
         select 1 from transaction where transaction.matched_invoice_id = buying_invoice.id
       )`,
    [companyId],
  );
  return rows;
}

export async function runAutoMatching(companySiren: string): Promise<MatchingSummary> {
  const client = await db.connect();

  try {
    await client.query("begin");

    const {
      rows: [company],
    } = await client.query<{ id: string }>(`select id from company where siren = $1`, [
      companySiren,
    ]);
    if (!company) {
      throw new Error(`No company with SIREN ${companySiren}`);
    }

    await client.query(`select pg_advisory_xact_lock(hashtext($1))`, [company.id]);

    const transactions = await loadTransactions(client, company.id);
    const invoices = await loadInvoices(client, company.id);
    const matches = matchAll(transactions, invoices);

    await client.query(
      `update transaction
       set matched_invoice_id = match.invoice_id
       from unnest($1::uuid[], $2::uuid[]) as match(transaction_id, invoice_id)
       where transaction.id = match.transaction_id`,
      [[...matches.keys()], [...matches.values()]],
    );

    await client.query("commit");
    return { matched: matches.size, eligible: transactions.length };
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
