import { db } from "./db";

type TransactionRow = {
  id: string;
  amount_cents: number;
  label: string;
  date: Date;
};

type InvoiceRow = {
  id: string;
  supplier_name: string;
  invoice_number: string;
  total_cents: number;
  due_date: Date;
};

export function normalizeLabel(value: string): string {
  return value.trim().toLowerCase();
}

function toCalendarDay(value: Date | string): number {
  if (typeof value === "string") {
    const [year, month, day] = value.slice(0, 10).split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  }
  return Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
}

export function dayDiff(a: Date | string, b: Date | string): number {
  return Math.round((toCalendarDay(a) - toCalendarDay(b)) / 86_400_000);
}

function scoreCandidate(
  transaction: TransactionRow,
  invoice: InvoiceRow,
): number {
  const label = normalizeLabel(transaction.label);
  let score = Math.abs(dayDiff(transaction.date, invoice.due_date));

  if (
    label.includes(normalizeLabel(invoice.supplier_name)) ||
    label.includes(normalizeLabel(invoice.invoice_number))
  ) {
    score -= 100;
  }

  return score;
}

function findMatch(
  transaction: TransactionRow,
  invoices: InvoiceRow[],
): InvoiceRow | null {
  const candidates = invoices
    .filter((invoice) => invoice.total_cents === -transaction.amount_cents)
    .filter((invoice) => {
      const diff = dayDiff(transaction.date, invoice.due_date);
      return diff >= -30 && diff <= 3;
    });

  if (candidates.length === 0) {
    return null;
  }

  const scored = candidates.map((invoice) => ({
    invoice,
    score: scoreCandidate(transaction, invoice),
  }));
  scored.sort((a, b) => a.score - b.score);
  return scored[0].invoice;
}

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
