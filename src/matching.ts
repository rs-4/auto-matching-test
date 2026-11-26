export type TransactionRow = {
  id: string;
  amount_cents: number;
  label: string;
  date: Date;
};

export type InvoiceRow = {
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

export function findMatch(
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
