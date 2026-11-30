-- Expense-specific transaction fields and atomic expense recording.
-- Apply after Database/loans_migration.sql, which provides BankAccounts and
-- BankAccountID on Transactions.
begin;

alter table public."Transactions"
    add column if not exists "Category" text,
    add column if not exists "CategoryDefinition" text,
    add column if not exists "ExpenseName" text,
    add column if not exists "PaymentSource" text,
    add column if not exists "Notes" text;

alter table public."Transactions"
    alter column "Payroll" drop not null;

create or replace function public.record_expense_transaction(
    p_amount numeric,
    p_date date,
    p_category text,
    p_category_definition text,
    p_expense_name text,
    p_payment_source text,
    p_bank_account_id uuid,
    p_notes text
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_account public."BankAccounts"%rowtype;
    v_sender text;
    v_transaction_id uuid;
begin
    if v_user_id is null then raise exception 'Authentication required'; end if;
    if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
        raise exception 'Expense amount must be positive and use no more than two decimal places';
    end if;
    if p_date is null then raise exception 'Expense date is required'; end if;
    if p_category is null or length(trim(p_category)) not between 1 and 100 then
        raise exception 'Expense category must contain between 1 and 100 characters';
    end if;
    if p_category_definition is null or length(trim(p_category_definition)) not between 1 and 120 then
        raise exception 'Category definition must contain between 1 and 120 characters';
    end if;
    if p_expense_name is null or length(trim(p_expense_name)) not between 1 and 120 then
        raise exception 'Expense name must contain between 1 and 120 characters';
    end if;
    if p_notes is not null and length(p_notes) > 2000 then
        raise exception 'Expense notes cannot exceed 2000 characters';
    end if;

    if p_payment_source = 'Cash' then
        if p_bank_account_id is not null then
            raise exception 'Cash expenses cannot be assigned to a bank account';
        end if;
        v_sender := 'Cash';
    elsif p_payment_source = 'Bank / E-Wallet' then
        if p_bank_account_id is null then
            raise exception 'Select a registered bank or e-wallet';
        end if;
        select * into v_account
        from public."BankAccounts"
        where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id
        for update;
        if not found then raise exception 'Expense payment account not found'; end if;
        if p_amount > v_account."Balance" then raise exception 'Insufficient account balance'; end if;

        update public."BankAccounts"
        set "Balance" = "Balance" - p_amount
        where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id;
        v_sender := v_account."Name";
    else
        raise exception 'Choose Cash or a registered Bank / E-Wallet';
    end if;

    insert into public."Transactions" (
        "UserID", "Date", "Payroll", "Sender", "Amount", "Reciever", "Purpose",
        "Transaction", "BankAccountID", "Category", "CategoryDefinition",
        "ExpenseName", "PaymentSource", "Notes"
    ) values (
        v_user_id, p_date, null, v_sender, p_amount, trim(p_expense_name),
        trim(p_category_definition), 'Expenses', p_bank_account_id, trim(p_category),
        trim(p_category_definition), trim(p_expense_name), p_payment_source, nullif(trim(p_notes), '')
    ) returning "TransactionID" into v_transaction_id;

    return v_transaction_id;
end;
$$;

revoke all on function public.record_expense_transaction(numeric, date, text, text, text, text, uuid, text) from public;
grant execute on function public.record_expense_transaction(numeric, date, text, text, text, text, uuid, text) to authenticated;

commit;
