-- Check both expense paths with an isolated test account and no committed data.
begin;
set local lock_timeout = '3s';

do $test$
declare
    owner_id uuid;
    bank uuid;
    cash_id uuid;
    debit_id uuid;
    op uuid := gen_random_uuid();
begin
    select id into strict owner_id from auth.users limit 1;
    perform set_config('request.jwt.claim.sub', owner_id::text, true);
    insert into public."BankAccounts" ("Name", "Vendor", "Balance", "UserID")
    values ('Expense test ' || gen_random_uuid(), 'Test', 100, owner_id)
    returning "BankAccountID" into bank;
    set local role authenticated;

    cash_id := public.record_expense_transaction(
        20, current_date, 'Daily Expenses', 'Test cash', 'Cash', null, null, gen_random_uuid()
    );
    if not exists (select from public."Transactions" where "TransactionID" = cash_id
        and "Type" = 'Expenses' and "Category" = 'Daily Expenses' and "Purpose" is null
        and "ExpenseName" = 'Test cash' and "BankAccountID" is null and "Amount" = 20)
    then raise exception 'Cash expense mismatch'; end if;

    debit_id := public.record_expense_transaction(
        12.34, current_date, 'Transportation', 'Test ride', 'Bank / E-Wallet', bank, 'Notes', op
    );
    if debit_id is distinct from public.record_expense_transaction(
        12.34, current_date, 'Transportation', 'Test ride', 'Bank / E-Wallet', bank, 'Notes', op
    ) then raise exception 'Expense retry mismatch'; end if;
    if not exists (select from public."Transactions" where "TransactionID" = debit_id
        and "Category" = 'Transportation' and "ExpenseName" = 'Test ride' and "Purpose" is null
        and "Notes" = 'Notes' and "BankAccountID" = bank and "Amount" = 12.34)
        or (select "Balance" from public."BankAccounts" where "BankAccountID" = bank) is distinct from 87.66
    then raise exception 'Bank expense mismatch'; end if;
    reset role;
end;
$test$;
select 'Expense tests passed' as result;
rollback;
