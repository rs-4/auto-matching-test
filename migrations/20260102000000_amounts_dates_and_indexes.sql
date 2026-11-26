alter table transaction
  alter column amount type numeric(12, 2) using round(amount::numeric, 2);

alter table buying_invoice
  alter column tax_free_total type numeric(12, 2) using round(tax_free_total::numeric, 2),
  alter column vat_amount type numeric(12, 2) using round(vat_amount::numeric, 2),
  alter column due_date type date using due_date::date;

create unique index transaction_matched_invoice_id_key
  on transaction (matched_invoice_id)
  where matched_invoice_id is not null;

create index transaction_account_id_idx on transaction (account_id);
create index account_company_id_idx on account (company_id);
create index buying_invoice_company_id_idx on buying_invoice (company_id);
