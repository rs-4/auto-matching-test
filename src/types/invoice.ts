export type InvoiceRow = {
  id: string;
  supplier_name: string | null;
  invoice_number: string | null;
  total_cents: number;
  due_date: Date;
};
