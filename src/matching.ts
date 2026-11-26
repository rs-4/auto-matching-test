export type TransactionRow = {
  id: string;
  amount_cents: number;
  label: string;
  date: Date;
};

export type InvoiceRow = {
  id: string;
  supplier_name: string | null;
  invoice_number: string | null;
  total_cents: number;
  due_date: Date;
};

const LEGAL_FORMS = new Set(["sa", "sas", "sasu", "sarl", "eurl", "sci"]);

function words(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export function mentions(label: string, text: string | null): boolean {
  if (!text) return false;
  const wanted = words(text).filter((word) => !LEGAL_FORMS.has(word));
  if (wanted.length === 0) return false;
  return ` ${words(label).join(" ")} `.includes(` ${wanted.join(" ")} `);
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
  let score = Math.abs(dayDiff(transaction.date, invoice.due_date));

  if (mentions(transaction.label, invoice.invoice_number)) {
    score -= 1000;
  }
  if (mentions(transaction.label, invoice.supplier_name)) {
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

  if (scored.length > 1 && scored[0].score === scored[1].score) {
    return null;
  }

  return scored[0].invoice;
}

function groupBy<T, K>(items: T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}

function pickClaimant(invoice: InvoiceRow, claimants: TransactionRow[]): TransactionRow | null {
  if (claimants.length === 1) return claimants[0];

  const citing = claimants.filter((transaction) =>
    mentions(transaction.label, invoice.invoice_number),
  );
  return citing.length === 1 ? citing[0] : null;
}

export function matchAll(
  transactions: TransactionRow[],
  invoices: InvoiceRow[],
): Map<string, string> {
  const invoicesByAmount = groupBy(invoices, (invoice) => invoice.total_cents);
  const matches = new Map<string, string>();
  const taken = new Set<string>();

  let progress = true;
  while (progress) {
    progress = false;

    const claims = new Map<InvoiceRow, TransactionRow[]>();
    for (const transaction of transactions) {
      if (matches.has(transaction.id)) continue;

      const candidates = (invoicesByAmount.get(-transaction.amount_cents) ?? []).filter(
        (invoice) => !taken.has(invoice.id),
      );
      const invoice = findMatch(transaction, candidates);
      if (!invoice) continue;

      const claimants = claims.get(invoice);
      if (claimants) claimants.push(transaction);
      else claims.set(invoice, [transaction]);
    }

    for (const [invoice, claimants] of claims) {
      const winner = pickClaimant(invoice, claimants);
      if (!winner) continue;

      matches.set(winner.id, invoice.id);
      taken.add(invoice.id);
      progress = true;
    }
  }

  return matches;
}
