import { db } from "./db";
import { findMatch, type InvoiceRow, type TransactionRow } from "./matching";

async function getCandidates(companyId: string): Promise<InvoiceRow[]> {
  const { rows } = await db.query(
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

export async function runAutoMatching(companySiren: string): Promise<void> {
  const {
    rows: [company],
  } = await db.query(`select * from company where siren = $1`, [companySiren]);

  const { rows: transactions } = await db.query<TransactionRow>(
    `select transaction.id, transaction.label, transaction.date,
            round(transaction.amount * 100)::bigint as amount_cents
     from transaction
     join account on account.id = transaction.account_id
     where account.company_id = $1
       and transaction.amount < 0
       and transaction.status = 'Booked'
       and transaction.deleted_at is null
       and transaction.matched_invoice_id is null`,
    [company.id],
  );

  let matched = 0;

  for (const transaction of transactions) {
    try {
      const invoice = findMatch(transaction, await getCandidates(company.id));
      if (!invoice) {
        continue;
      }

      await db.query(
        `update transaction set matched_invoice_id = $1 where id = $2`,
        [invoice.id, transaction.id],
      );
      matched++;
    } catch (e) {
      console.log("skip", e);
    }
  }

  console.log(`Matched ${matched} of ${transactions.length} transactions`);
}
