-- Apply after loans_migration.sql and expenses_migration.sql.
-- Transaction writes use authenticated RPCs so balance changes and history rows
-- are committed together.
begin;

alter table public."BankAccounts"
    add column if not exists "Vendor" text,
    add column if not exists "OperationID" uuid;

alter table public."Transactions"
    add column if not exists "Type" text,
    add column if not exists "OperationID" uuid,
    add column if not exists "DestinationBankAccountID" uuid references public."BankAccounts"("BankAccountID"),
    add column if not exists "Category" text,
    add column if not exists "CategoryDefinition" text,
    add column if not exists "ExpenseName" text,
    add column if not exists "PaymentSource" text,
    add column if not exists "Notes" text;

do $$
begin
    if exists (
        select 1
        from public."BankAccounts"
        group by "UserID", lower(trim("Name"))
        having count(*) > 1
    ) then
        raise exception 'Duplicate bank account names exist for one or more users. Rename or remove duplicates before applying this migration.';
    end if;
end;
$$;

create unique index if not exists bank_accounts_user_name_ci_unique_idx
    on public."BankAccounts" ("UserID", lower(trim("Name")));
create unique index if not exists bank_accounts_operation_unique_idx
    on public."BankAccounts" ("UserID", "OperationID")
    where "OperationID" is not null;
create unique index if not exists transactions_operation_unique_idx
    on public."Transactions" ("UserID", "OperationID")
    where "OperationID" is not null;
create index if not exists transactions_user_date_idx
    on public."Transactions" ("UserID", "Date" desc);

update public."Transactions"
set "Type" = coalesce(
        "Type",
        case
            when lower(coalesce("Transaction", '')) = 'bank transfer' then 'Transfer'
            when lower(coalesce("Transaction", '')) in ('expenses', 'loan')
                or coalesce("Purpose", '') ilike 'loan payment:%' then 'Expenses'
            else 'Income'
        end
    ),
    "Category" = coalesce(
        "Category",
        case
            when lower(coalesce("Transaction", '')) = 'bank transfer' then 'Bank Transfer'
            when lower(coalesce("Transaction", '')) = 'loan'
                or coalesce("Purpose", '') ilike 'loan payment:%' then 'Pay Loan'
            when lower(coalesce("Transaction", '')) = 'expenses' then 'Expenses'
            when lower(coalesce("Transaction", '')) = 'daily allowance' then 'Daily Allowance'
            else 'Payroll'
        end
    ),
    "Transaction" = case
        when lower(coalesce("Transaction", '')) = 'expenses'
            then coalesce(nullif(trim("ExpenseName"), ''), nullif(trim("Purpose"), ''), "Transaction")
        when lower(coalesce("Transaction", '')) = 'loan'
            and coalesce("Purpose", '') ilike 'loan payment:%'
            then 'Pay Loan: ' || trim(regexp_replace("Purpose", '^loan payment:\s*', '', 'i'))
        else "Transaction"
    end,
    "PaymentSource" = coalesce(
        "PaymentSource",
        case when "Sender" = 'Cash' then 'Cash'
             when "BankAccountID" is not null then "Sender"
             else null end
    );

drop function if exists public.create_loan_with_schedule(text, numeric, numeric, text, date, integer, boolean);
drop function if exists public.record_loan_payment(uuid, uuid, uuid, numeric, date);
drop function if exists public.record_payroll_transaction(uuid, numeric, date);
drop function if exists public.record_expense_transaction(numeric, date, text, text, text, text, uuid, text);

create or replace function public.create_loan_with_schedule(
    p_name text,
    p_original_amount numeric,
    p_monthly_amount numeric,
    p_vendor text,
    p_date_of_loan date,
    p_duration_months integer,
    p_monthly_required boolean,
    p_operation_id uuid
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_loan_id uuid;
    v_period integer;
    v_month date;
    v_due_date date;
    v_due_day integer;
begin
    if v_user_id is null then raise exception 'Authentication required'; end if;
    if p_operation_id is null then raise exception 'Request identifier is required'; end if;

    select "LoanID" into v_loan_id from public."Transactions"
    where "UserID" = v_user_id and "OperationID" = p_operation_id;
    if found then return v_loan_id; end if;

    if p_name is null or length(trim(p_name)) not between 1 and 100 then raise exception 'Enter a loan name (up to 100 characters)'; end if;
    if p_vendor is null or length(trim(p_vendor)) not between 1 and 100 then raise exception 'Enter a vendor (up to 100 characters)'; end if;
    if p_original_amount is null or p_original_amount <= 0 or p_original_amount <> round(p_original_amount, 2) then
        raise exception 'Loan amount must be positive and use no more than two decimal places';
    end if;
    if p_date_of_loan is null or p_date_of_loan > current_date then raise exception 'Loan date must be today or earlier'; end if;
    if p_duration_months is null or p_duration_months <= 0 then raise exception 'Loan duration must be a positive number of months'; end if;
    if p_monthly_required is null then raise exception 'Choose whether monthly payments are required'; end if;
    if p_monthly_required and (p_monthly_amount is null or p_monthly_amount <= 0
        or p_monthly_amount <> round(p_monthly_amount, 2)) then
        raise exception 'Monthly amount must be positive and use no more than two decimal places';
    end if;
    if not p_monthly_required and p_monthly_amount is not null
        and (p_monthly_amount <= 0 or p_monthly_amount <> round(p_monthly_amount, 2)) then
        raise exception 'Optional monthly amount must be positive and use no more than two decimal places';
    end if;

    v_due_day := extract(day from p_date_of_loan)::integer;
    insert into public."Loans" (
        "UserID", "Name", "Type", "Vendor", "OriginalAmount", "Status",
        "DateOfLoan", "DueDay", "DurationMonths", "MonthlyAmount", "MonthlyRequired"
    ) values (
        v_user_id, trim(p_name), case when p_monthly_required then 'Installment' else 'Flexible' end,
        trim(p_vendor), p_original_amount, 'active', p_date_of_loan, v_due_day,
        p_duration_months, p_monthly_amount, p_monthly_required
    ) returning "LoanID" into v_loan_id;

    if p_monthly_required then
        for v_period in 1..p_duration_months loop
            v_month := (date_trunc('month', p_date_of_loan) + make_interval(months => v_period))::date;
            v_due_date := v_month + (
                least(v_due_day, extract(day from ((v_month + interval '1 month') - interval '1 day'))::integer) - 1
            );
            insert into public."LoanPaymentSchedules" (
                "UserID", "LoanID", "PeriodNumber", "DueDate", "AmountDue"
            ) values (v_user_id, v_loan_id, v_period, v_due_date, p_monthly_amount);
        end loop;
    end if;

    insert into public."Transactions" (
        "UserID", "Date", "Payroll", "Sender", "Amount", "Reciever", "Purpose",
        "Transaction", "LoanID", "Category", "Type", "OperationID"
    ) values (
        v_user_id, p_date_of_loan, null, 'Loan', p_original_amount, trim(p_vendor),
        'Add Loan: ' || trim(p_name), 'Add Loan: ' || trim(p_name), v_loan_id,
        'Add Loan', 'Expenses', p_operation_id
    );

    return v_loan_id;
end;
$$;

create or replace function public.record_loan_payment(
    p_loan_id uuid,
    p_schedule_id uuid,
    p_bank_account_id uuid,
    p_amount numeric,
    p_payment_date date,
    p_operation_id uuid
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_loan public."Loans"%rowtype;
    v_schedule public."LoanPaymentSchedules"%rowtype;
    v_account public."BankAccounts"%rowtype;
    v_installment_paid numeric(14,2);
    v_loan_paid numeric(14,2);
    v_payment_id uuid;
    v_transaction_id uuid;
    v_existing_transaction_id uuid;
    v_month_of_payment date;
begin
    if v_user_id is null then raise exception 'Authentication required'; end if;
    if p_operation_id is null then raise exception 'Request identifier is required'; end if;

    select "TransactionID" into v_existing_transaction_id from public."Transactions"
    where "UserID" = v_user_id and "OperationID" = p_operation_id;
    if found then
        select "PaymentID" into v_payment_id from public."LoanPayments"
        where "TransactionID" = v_existing_transaction_id and "UserID" = v_user_id;
        if v_payment_id is null then raise exception 'The earlier loan payment is incomplete'; end if;
        return v_payment_id;
    end if;

    if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
        raise exception 'Payment amount must be positive and use no more than two decimal places';
    end if;
    if p_payment_date is null or p_payment_date > current_date then raise exception 'Payment date must be today or earlier'; end if;

    select * into v_loan from public."Loans"
    where "LoanID" = p_loan_id and "UserID" = v_user_id for update;
    if not found or v_loan."Status" <> 'active' then raise exception 'Active loan not found'; end if;

    if v_loan."MonthlyRequired" then
        if p_schedule_id is null then raise exception 'Select an installment month for this loan'; end if;
        select * into v_schedule from public."LoanPaymentSchedules"
        where "ScheduleID" = p_schedule_id and "LoanID" = p_loan_id and "UserID" = v_user_id for update;
        if not found then raise exception 'Payment schedule not found for this loan'; end if;
        v_month_of_payment := date_trunc('month', v_schedule."DueDate")::date;
        select coalesce(sum("Amount"), 0) into v_installment_paid from public."LoanPayments"
        where "ScheduleID" = p_schedule_id and "LoanID" = p_loan_id and "UserID" = v_user_id;
        if p_amount > v_schedule."AmountDue" - v_installment_paid then
            raise exception 'Payment exceeds the remaining installment amount';
        end if;
    else
        if p_schedule_id is not null then raise exception 'This loan does not have monthly installments'; end if;
        v_month_of_payment := null;
    end if;

    select coalesce(sum("Amount"), 0) into v_loan_paid from public."LoanPayments"
    where "LoanID" = p_loan_id and "UserID" = v_user_id;
    if p_amount > v_loan."OriginalAmount" - v_loan_paid then raise exception 'Payment exceeds the remaining loan balance'; end if;

    select * into v_account from public."BankAccounts"
    where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id for update;
    if not found then raise exception 'Payment account not found'; end if;
    if p_amount > v_account."Balance" then raise exception 'Insufficient account balance'; end if;

    insert into public."LoanPayments" (
        "UserID", "LoanID", "ScheduleID", "BankAccountID", "Amount",
        "PaymentDate", "MonthOfPayment", "Adjustment"
    ) values (
        v_user_id, p_loan_id, p_schedule_id, p_bank_account_id, p_amount,
        p_payment_date, v_month_of_payment, 0
    ) returning "PaymentID" into v_payment_id;

    update public."BankAccounts" set "Balance" = "Balance" - p_amount
    where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id;

    insert into public."Transactions" (
        "UserID", "Date", "Payroll", "Sender", "Amount", "Reciever", "Purpose",
        "Transaction", "BankAccountID", "LoanID", "ScheduleID", "Category",
        "CategoryDefinition", "ExpenseName", "PaymentSource", "Type", "OperationID"
    ) values (
        v_user_id, p_payment_date, null, v_account."Name", p_amount, v_loan."Vendor",
        'Loan payment: ' || v_loan."Name", 'Pay Loan: ' || v_loan."Name",
        p_bank_account_id, p_loan_id, p_schedule_id, 'Pay Loan',
        'Loan payment', v_loan."Name", v_account."Name", 'Expenses', p_operation_id
    ) returning "TransactionID" into v_transaction_id;

    update public."LoanPayments" set "TransactionID" = v_transaction_id
    where "PaymentID" = v_payment_id and "UserID" = v_user_id;

    if v_loan."OriginalAmount" - v_loan_paid - p_amount <= 0 then
        update public."Loans" set "Status" = 'closed'
        where "LoanID" = p_loan_id and "UserID" = v_user_id;
    end if;

    return v_payment_id;
end;
$$;

create or replace function public.record_payroll_transaction(
    p_bank_account_id uuid,
    p_amount numeric,
    p_date date,
    p_operation_id uuid
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_account public."BankAccounts"%rowtype;
    v_payroll integer;
    v_transaction_id uuid;
begin
    if v_user_id is null then raise exception 'Authentication required'; end if;
    if p_operation_id is null then raise exception 'Request identifier is required'; end if;
    select "TransactionID" into v_transaction_id from public."Transactions"
    where "UserID" = v_user_id and "OperationID" = p_operation_id;
    if found then return v_transaction_id; end if;
    if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
        raise exception 'Payroll amount must be positive and use no more than two decimal places';
    end if;
    if p_date is null or p_date > current_date then raise exception 'Payroll date must be today or earlier'; end if;

    select * into v_account from public."BankAccounts"
    where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id for update;
    if not found then raise exception 'Payroll destination account not found'; end if;
    v_payroll := case when extract(day from p_date) >= 26 or extract(day from p_date) <= 10 then 1 else 2 end;

    update public."BankAccounts" set "Balance" = "Balance" + p_amount
    where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id;

    insert into public."Transactions" (
        "UserID", "Date", "Payroll", "Sender", "Amount", "Reciever", "Purpose",
        "Transaction", "BankAccountID", "Category", "Type", "PaymentSource", "OperationID"
    ) values (
        v_user_id, p_date, v_payroll, 'Payroll', p_amount, v_account."Name",
        'Payroll deposit', 'Payroll', p_bank_account_id, 'Payroll', 'Income',
        v_account."Name", p_operation_id
    ) returning "TransactionID" into v_transaction_id;
    return v_transaction_id;
end;
$$;

create or replace function public.record_expense_transaction(
    p_amount numeric,
    p_date date,
    p_category text,
    p_category_definition text,
    p_expense_name text,
    p_payment_source text,
    p_bank_account_id uuid,
    p_notes text,
    p_operation_id uuid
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
    if p_operation_id is null then raise exception 'Request identifier is required'; end if;
    select "TransactionID" into v_transaction_id from public."Transactions"
    where "UserID" = v_user_id and "OperationID" = p_operation_id;
    if found then return v_transaction_id; end if;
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
    if p_notes is not null and length(p_notes) > 2000 then raise exception 'Expense notes cannot exceed 2000 characters'; end if;

    if p_payment_source = 'Cash' then
        if p_bank_account_id is not null then raise exception 'Cash expenses cannot be assigned to a bank account'; end if;
        v_sender := 'Cash';
    elsif p_payment_source = 'Bank / E-Wallet' then
        if p_bank_account_id is null then raise exception 'Select a registered bank or e-wallet'; end if;
        select * into v_account from public."BankAccounts"
        where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id for update;
        if not found then raise exception 'Expense payment account not found'; end if;
        if p_amount > v_account."Balance" then raise exception 'Insufficient account balance'; end if;
        update public."BankAccounts" set "Balance" = "Balance" - p_amount
        where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id;
        v_sender := v_account."Name";
    else
        raise exception 'Choose Cash or a registered Bank / E-Wallet';
    end if;

    insert into public."Transactions" (
        "UserID", "Date", "Payroll", "Sender", "Amount", "Reciever", "Purpose",
        "Transaction", "BankAccountID", "Category", "CategoryDefinition",
        "ExpenseName", "PaymentSource", "Notes", "Type", "OperationID"
    ) values (
        v_user_id, p_date, null, v_sender, p_amount, trim(p_expense_name),
        trim(p_category_definition), trim(p_expense_name), p_bank_account_id,
        trim(p_category), trim(p_category_definition), trim(p_expense_name),
        p_payment_source, nullif(trim(p_notes), ''), 'Expenses', p_operation_id
    ) returning "TransactionID" into v_transaction_id;
    return v_transaction_id;
end;
$$;

create or replace function public.create_bank_account(
    p_name text,
    p_vendor text,
    p_balance numeric,
    p_date date,
    p_operation_id uuid
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_account_id uuid;
    v_transaction_id uuid;
begin
    if v_user_id is null then raise exception 'Authentication required'; end if;
    if p_operation_id is null then raise exception 'Request identifier is required'; end if;
    select "BankAccountID" into v_account_id from public."BankAccounts"
    where "UserID" = v_user_id and "OperationID" = p_operation_id;
    if found then return v_account_id; end if;
    if p_name is null or length(trim(p_name)) not between 1 and 60 then
        raise exception 'Enter an account name (up to 60 characters)';
    end if;
    if p_vendor is null or length(trim(p_vendor)) not between 1 and 100 then
        raise exception 'Enter an account vendor (up to 100 characters)';
    end if;
    if p_balance is null or p_balance < 0 or p_balance <> round(p_balance, 2) then
        raise exception 'Initial balance must be zero or more and use no more than two decimal places';
    end if;
    if p_date is null then raise exception 'Account creation date is required'; end if;
    if exists (
        select 1 from public."BankAccounts"
        where "UserID" = v_user_id and lower(trim("Name")) = lower(trim(p_name))
    ) then raise exception 'An account with this name already exists'; end if;

    begin
        insert into public."BankAccounts" ("UserID", "Name", "Vendor", "Balance", "OperationID")
        values (v_user_id, trim(p_name), trim(p_vendor), p_balance, p_operation_id)
        returning "BankAccountID" into v_account_id;
    exception when unique_violation then
        select "BankAccountID" into v_account_id from public."BankAccounts"
        where "UserID" = v_user_id and "OperationID" = p_operation_id;
        if found then return v_account_id; end if;
        raise exception 'An account with this name already exists';
    end;

    if p_balance > 0 then
        insert into public."Transactions" (
            "UserID", "Date", "Payroll", "Sender", "Amount", "Reciever", "Purpose",
            "Transaction", "BankAccountID", "Category", "Type", "PaymentSource", "OperationID"
        ) values (
            v_user_id, p_date, null, trim(p_name), p_balance, trim(p_name),
            'Initial account balance', 'Add Bank: ' || trim(p_name), v_account_id,
            'Add Bank', 'Income', trim(p_name), p_operation_id
        ) returning "TransactionID" into v_transaction_id;
    end if;
    return v_account_id;
end;
$$;

create or replace function public.record_bank_transfer(
    p_source_account_id uuid,
    p_destination_account_id uuid,
    p_amount numeric,
    p_date date,
    p_purpose text,
    p_operation_id uuid
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
    v_user_id uuid := auth.uid();
    v_source public."BankAccounts"%rowtype;
    v_destination public."BankAccounts"%rowtype;
    v_transaction_id uuid;
begin
    if v_user_id is null then raise exception 'Authentication required'; end if;
    if p_operation_id is null then raise exception 'Request identifier is required'; end if;
    select "TransactionID" into v_transaction_id from public."Transactions"
    where "UserID" = v_user_id and "OperationID" = p_operation_id;
    if found then return v_transaction_id; end if;
    if p_source_account_id is null or p_destination_account_id is null
        or p_source_account_id = p_destination_account_id then
        raise exception 'Choose different source and destination accounts';
    end if;
    if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
        raise exception 'Transfer amount must be positive and use no more than two decimal places';
    end if;
    if p_date is null or p_date > current_date then raise exception 'Transfer date must be today or earlier'; end if;
    if p_purpose is null or length(trim(p_purpose)) not between 1 and 2000 then
        raise exception 'Transfer purpose must contain between 1 and 2000 characters';
    end if;

    perform "BankAccountID" from public."BankAccounts"
    where "UserID" = v_user_id
      and "BankAccountID" in (p_source_account_id, p_destination_account_id)
    order by "BankAccountID" for update;

    select * into v_source from public."BankAccounts"
    where "BankAccountID" = p_source_account_id and "UserID" = v_user_id;
    if not found then raise exception 'Source account not found'; end if;
    select * into v_destination from public."BankAccounts"
    where "BankAccountID" = p_destination_account_id and "UserID" = v_user_id;
    if not found then raise exception 'Destination account not found'; end if;
    if p_amount > v_source."Balance" then raise exception 'Insufficient account balance'; end if;

    update public."BankAccounts" set "Balance" = "Balance" - p_amount
    where "BankAccountID" = p_source_account_id and "UserID" = v_user_id;
    update public."BankAccounts" set "Balance" = "Balance" + p_amount
    where "BankAccountID" = p_destination_account_id and "UserID" = v_user_id;

    insert into public."Transactions" (
        "UserID", "Date", "Payroll", "Sender", "Amount", "Reciever", "Purpose",
        "Transaction", "BankAccountID", "DestinationBankAccountID", "Category",
        "Type", "PaymentSource", "OperationID"
    ) values (
        v_user_id, p_date, null, v_source."Name", p_amount, v_destination."Name",
        trim(p_purpose), 'Bank Transfer', p_source_account_id, p_destination_account_id,
        'Bank Transfer', 'Transfer', v_source."Name", p_operation_id
    ) returning "TransactionID" into v_transaction_id;
    return v_transaction_id;
end;
$$;

revoke all on function public.create_loan_with_schedule(text, numeric, numeric, text, date, integer, boolean, uuid) from public;
grant execute on function public.create_loan_with_schedule(text, numeric, numeric, text, date, integer, boolean, uuid) to authenticated;
revoke all on function public.record_loan_payment(uuid, uuid, uuid, numeric, date, uuid) from public;
grant execute on function public.record_loan_payment(uuid, uuid, uuid, numeric, date, uuid) to authenticated;
revoke all on function public.record_payroll_transaction(uuid, numeric, date, uuid) from public;
grant execute on function public.record_payroll_transaction(uuid, numeric, date, uuid) to authenticated;
revoke all on function public.record_expense_transaction(numeric, date, text, text, text, text, uuid, text, uuid) from public;
grant execute on function public.record_expense_transaction(numeric, date, text, text, text, text, uuid, text, uuid) to authenticated;
revoke all on function public.create_bank_account(text, text, numeric, date, uuid) from public;
grant execute on function public.create_bank_account(text, text, numeric, date, uuid) to authenticated;
revoke all on function public.record_bank_transfer(uuid, uuid, numeric, date, text, uuid) from public;
grant execute on function public.record_bank_transfer(uuid, uuid, numeric, date, text, uuid) to authenticated;

commit;
