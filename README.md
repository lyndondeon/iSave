# iSave
# Database migrations

For a new setup, run [Supabase queries.sql](Database/Supabase%20queries.sql) first, then [loan_category_fix.sql](Database/loan_category_fix.sql). Once the monthly bills schema is in place, apply [monthly_bill_payments.sql](Database/monthly_bill_payments.sql) and the [versioned migrations](supabase/migrations) in chronological order.

For an installation already on the loan and bill registration migration, apply [the expense update](supabase/migrations/20261219152622_remove_expense_category_definition.sql) once, together with the updated frontend. This removes the definition field and its generated duplicates in Purpose across all users. It also updates the expense, monthly bill and loan payment functions. Do not rerun older setup scripts on an upgraded project.

The transactions migration adds explicit transaction types, account vendor and idempotency fields, and atomic RPCs for loan creation/payments, payroll, expenses, bank accounts, and transfers. It also enforces case-insensitive bank account name uniqueness per user. If it reports existing duplicate account names, rename or remove the duplicates before retrying. The Expenses modal uses a searchable category list and optional notes.
