# iSave

## v1.3.0 Add Transaction preview

Sign in and select **Add Transaction** in the sidebar. The seven shortcuts use sample accounts, bills, loans and goals. Changes stay in memory and reset on reload. Open `AddTransaction/AddTransaction.html?preview=empty` to check the single-account and empty payment screens.

**View history** opens the existing Transactions page. Its forms and the Dashboard forms still use real records. No database migration is needed for this preview.

# Database migrations

For v1.2.0, apply [Plans and archives](supabase/migrations/20261221164630_plans_and_archives.sql) after the expense update if it is missing from the migration history. The migration keeps existing loan statuses and does not generate historical closing transactions.

Each page has its own Archive view. Calendar cash contributions only update goal progress. Bank and e-wallet contributions debit the selected account and appear in history as Goal Contribution, separate from expenses. A goal closes when savings reach its target or when Plans and Goals or Calendar next loads after its final day in Manila. Only submitting the Add Goal form creates a new goal. The page ignores local preview drafts.

For a new setup, run [Supabase queries.sql](Database/Supabase%20queries.sql) first, then [loan_category_fix.sql](Database/loan_category_fix.sql). Once the monthly bills schema is in place, apply [monthly_bill_payments.sql](Database/monthly_bill_payments.sql) and the [versioned migrations](supabase/migrations) in chronological order.

For an installation already on the loan and bill registration migration, apply [the expense update](supabase/migrations/20261219152622_remove_expense_category_definition.sql) once, together with the updated frontend. This removes the definition field and its generated duplicates in Purpose across all users. It also updates the expense, monthly bill and loan payment functions. Do not rerun older setup scripts on an upgraded project.

The transactions migration adds explicit transaction types, account vendor and idempotency fields, and atomic RPCs for loan creation/payments, payroll, expenses, bank accounts, and transfers. It also enforces case-insensitive bank account name uniqueness per user. If it reports existing duplicate account names, rename or remove the duplicates before retrying. The Expenses modal uses a searchable category list and optional notes.
