# iSave

## v1.3.0 Add Transaction

Sign in and select **Add Transaction** in the sidebar. The shortcuts use the signed-in user's accounts, unpaid bills, loan balances and goal schedules. Opening the page or a payment list only reads records. Each save calls one Supabase function.

To track cash on hand, turn on **Cash** in **Add Bank / E-Wallet** and enter the opening balance. The toggle starts off. Once registered, Cash is available in payment and deposit lists. Expenses use the existing Cash toggle. **Withdraw** credits the cash amount and debits the source account for the amount plus any fee. Only the fee counts as an expense. Earlier transactions do not change the opening balance.

# Database migrations

For v1.3.0, apply [Income and withdrawals](supabase/migrations/20261229054058_add_income_and_withdrawals.sql) after the goal payment sources migration. It adds owner-only detail tables and the `record_income` and `record_withdrawal` functions. The existing transfer and payroll functions use the Manila calendar day when validating dates. The migration does not backfill or rewrite any user records.

Apply [Registered Cash](supabase/migrations/20261229070725_track_registered_cash.sql) next. The Cash toggle sets both `Name` and `Vendor` to `Cash` in `BankAccounts`. A bank with the nickname Cash and a different vendor retains its existing behavior.

For v1.2.0, apply [Plans and archives](supabase/migrations/20261221164630_plans_and_archives.sql) after the expense update if it is missing from the migration history. The migration keeps existing loan statuses and does not generate historical closing transactions.

Each page has its own Archive view. Without a registered Cash account, cash contributions only update goal progress. Contributions from registered accounts debit the selected account and appear in history as Goal Contribution, separate from expenses. A goal closes when savings reach its target or when Plans and Goals or Calendar next loads after its final day in Manila. Only submitting the Add Goal form creates a new goal. The page ignores local preview drafts.

For a new setup, run [Supabase queries.sql](Database/Supabase%20queries.sql) first, then [loan_category_fix.sql](Database/loan_category_fix.sql). Once the monthly bills schema is in place, apply [monthly_bill_payments.sql](Database/monthly_bill_payments.sql) and the [versioned migrations](supabase/migrations) in chronological order.

For an installation already on the loan and bill registration migration, apply [the expense update](supabase/migrations/20261219152622_remove_expense_category_definition.sql) once, together with the updated frontend. This removes the definition field and its generated duplicates in Purpose across all users. It also updates the expense, monthly bill and loan payment functions. Do not rerun older setup scripts on an upgraded project.

The transactions migration adds explicit transaction types, account vendor and idempotency fields, and atomic RPCs for loan creation/payments, payroll, expenses, bank accounts, and transfers. It also enforces case-insensitive bank account name uniqueness per user. If it reports existing duplicate account names, rename or remove the duplicates before retrying. The Expenses modal uses a searchable category list and optional notes.
