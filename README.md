# iSave
# Database migrations

For a new setup, run [Supabase queries.sql](Database/Supabase%20queries.sql) first, then [loan_category_fix.sql](Database/loan_category_fix.sql).

For an existing installation with transaction and bank migrations, run only [loan_category_fix.sql](Database/loan_category_fix.sql) in the Supabase SQL Editor. The result should include `p_category text` in `loan_parameters`. The migration keeps existing loans and payment schedules intact.

The transactions migration adds explicit transaction types, account vendor and idempotency fields, and atomic RPCs for loan creation/payments, payroll, expenses, bank accounts, and transfers. It also enforces case-insensitive bank account name uniqueness per user. If it reports existing duplicate account names, rename or remove the duplicates before retrying. The Expenses modal uses a searchable category list and stores the category definition separately.
