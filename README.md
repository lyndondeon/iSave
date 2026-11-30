# iSave
# Database migrations

Apply these files in the Supabase SQL editor, in order:

1. `Database/loans_migration.sql`
2. `Database/expenses_migration.sql`
3. `Database/transactions_migration.sql`

The transactions migration adds explicit transaction types, account vendor and idempotency fields, and atomic RPCs for loan creation/payments, payroll, expenses, bank accounts, and transfers. It also enforces case-insensitive bank account name uniqueness per user. If it reports existing duplicate account names, rename or remove the duplicates before retrying. The Expenses modal stores category and category definition as user-entered text because the project has no category registry.