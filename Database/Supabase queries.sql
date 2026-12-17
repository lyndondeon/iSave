-- iSave Supabase SQL: consolidated migrations and RPC corrections
-- Apply this entire file in the Supabase SQL Editor in the order shown.
-- The existing standalone migration files are combined below in README order.
-- This file preserves their schema, relationships, policies, validation, and business logic.


-- ============================================================================
-- Loan Queries and Loan Schema Migration
-- Source: Database/loans_migration.sql
-- ============================================================================

-- The original Transactions table definition is absent from the repository.
-- This definition includes the columns used by the current JavaScript and the
-- committed migration/RPC source. UserID follows the same auth.users ownership
-- pattern used by the restored account and loan tables.
-- UsersTable is intentionally not recreated or altered: the source only proves
-- that a Username column is queried. It does not define its key, other columns,
-- signup trigger, or policies, so those definitions cannot safely be inferred.
create table if not exists public."Transactions" (
    "TransactionID" uuid primary key default gen_random_uuid(),
    "UserID" uuid not null default auth.uid() references auth.users(id) on delete cascade,
    "Date" date not null,
    "Payroll" integer,
    "Sender" text,
    "Amount" numeric(14,2) not null,
    "Reciever" text,
    "Purpose" text,
    "Transaction" text,
    "BankAccountID" uuid,
    "LoanID" uuid,
    "ScheduleID" uuid,
    "DestinationBankAccountID" uuid,
    "Type" text,
    "OperationID" uuid,
    "Category" text,
    "CategoryDefinition" text,
    "ExpenseName" text,
    "PaymentSource" text,
    "Notes" text,
    "created_at" timestamptz not null default now()
);

-- Bank accounts, loans, and payroll transaction support. Apply in the Supabase
-- SQL editor after reviewing the existing Transactions table and its RLS policies.
create table if not exists public."BankAccounts" (
    "BankAccountID" uuid primary key default gen_random_uuid(),
    "UserID" uuid not null default auth.uid() references auth.users(id) on delete cascade,
    "Name" text not null check (length(trim("Name")) between 1 and 60),
    "Balance" numeric(14,2) not null default 0 check ("Balance" >= 0),
    "created_at" timestamptz not null default now()
);

-- Loan terms for each borrower
create table if not exists public."Loans" (
    "LoanID" uuid primary key default gen_random_uuid(),
    "UserID" uuid not null default auth.uid() references auth.users(id) on delete cascade,
    "Name" text not null,
    "Type" text not null,
    "Vendor" text not null,
    "OriginalAmount" numeric(14,2) not null check ("OriginalAmount" > 0),
    "Status" text not null default 'active' check ("Status" in ('active','closed')),
    "created_at" timestamptz not null default now()
);

-- One row per scheduled installment
create table if not exists public."LoanPaymentSchedules" (
    "ScheduleID" uuid primary key default gen_random_uuid(),
    "UserID" uuid not null default auth.uid() references auth.users(id) on delete cascade,
    "LoanID" uuid not null references public."Loans"("LoanID") on delete cascade,
    "DueDate" date not null,
    "AmountDue" numeric(14,2) not null check ("AmountDue" > 0),
    "created_at" timestamptz not null default now(),
    unique ("ScheduleID", "LoanID", "UserID")
);

-- Payments made against a loan or installment
create table if not exists public."LoanPayments" (
    "PaymentID" uuid primary key default gen_random_uuid(),
    "UserID" uuid not null default auth.uid() references auth.users(id) on delete cascade,
    "LoanID" uuid not null,
    "ScheduleID" uuid not null,
    "BankAccountID" uuid not null references public."BankAccounts"("BankAccountID"),
    "Amount" numeric(14,2) not null check ("Amount" > 0),
    "PaymentDate" date not null default current_date,
    "created_at" timestamptz not null default now(),
    foreign key ("ScheduleID", "LoanID", "UserID") references public."LoanPaymentSchedules"("ScheduleID", "LoanID", "UserID") on delete restrict
);

-- Add transaction relationships after their referenced tables exist. The
-- checks make this safe to rerun without creating duplicate constraints.
do $$
begin
    if not exists (select 1 from pg_constraint where conrelid = 'public."Transactions"'::regclass and conname = 'transactions_bank_account_fkey') then
        alter table public."Transactions" add constraint transactions_bank_account_fkey
            foreign key ("BankAccountID") references public."BankAccounts"("BankAccountID");
    end if;
    if not exists (select 1 from pg_constraint where conrelid = 'public."Transactions"'::regclass and conname = 'transactions_loan_fkey') then
        alter table public."Transactions" add constraint transactions_loan_fkey
            foreign key ("LoanID") references public."Loans"("LoanID");
    end if;
    if not exists (select 1 from pg_constraint where conrelid = 'public."Transactions"'::regclass and conname = 'transactions_schedule_fkey') then
        alter table public."Transactions" add constraint transactions_schedule_fkey
            foreign key ("ScheduleID") references public."LoanPaymentSchedules"("ScheduleID");
    end if;
    if not exists (select 1 from pg_constraint where conrelid = 'public."Transactions"'::regclass and conname = 'transactions_destination_bank_account_fkey') then
        alter table public."Transactions" add constraint transactions_destination_bank_account_fkey
            foreign key ("DestinationBankAccountID") references public."BankAccounts"("BankAccountID");
    end if;
end;
$$;

-- Indexes for loans, schedules and payments
create index if not exists loan_user_status_idx on public."Loans" ("UserID", "Status");
create index if not exists loan_schedule_user_due_idx on public."LoanPaymentSchedules" ("UserID", "DueDate");
create index if not exists loan_payment_user_idx on public."LoanPayments" ("UserID", "LoanID");

alter table public."Transactions"
    add column if not exists "BankAccountID" uuid references public."BankAccounts"("BankAccountID"),
    add column if not exists "LoanID" uuid references public."Loans"("LoanID"),
    add column if not exists "ScheduleID" uuid references public."LoanPaymentSchedules"("ScheduleID");
-- Loan payments are not associated with either payroll cutoff.
alter table public."Transactions" alter column "Payroll" drop not null;

-- Row-level access for the signed-in user
alter table public."Transactions" enable row level security;
alter table public."BankAccounts" enable row level security;
alter table public."Loans" enable row level security;
alter table public."LoanPaymentSchedules" enable row level security;
alter table public."LoanPayments" enable row level security;
grant select, insert, update, delete on public."BankAccounts", public."Loans", public."LoanPaymentSchedules" to authenticated;
grant select on public."LoanPayments" to authenticated;
grant select on public."Transactions" to authenticated;

drop policy if exists "Users view own transactions" on public."Transactions";
create policy "Users view own transactions" on public."Transactions"
    for select using ("UserID" = auth.uid());

drop policy if exists "Users manage own bank accounts" on public."BankAccounts";
create policy "Users manage own bank accounts" on public."BankAccounts"
    for all using ("UserID" = auth.uid()) with check ("UserID" = auth.uid());
drop policy if exists "Users manage own loans" on public."Loans";
create policy "Users manage own loans" on public."Loans"
    for all using ("UserID" = auth.uid()) with check ("UserID" = auth.uid());
drop policy if exists "Users manage own loan schedules" on public."LoanPaymentSchedules";
create policy "Users manage own loan schedules" on public."LoanPaymentSchedules"
    for all using ("UserID" = auth.uid()) with check ("UserID" = auth.uid());
drop policy if exists "Users view own loan payments" on public."LoanPayments";
create policy "Users view own loan payments" on public."LoanPayments"
    for select using ("UserID" = auth.uid());

-- Remove the earlier payment function before adding its safer replacement.
drop function if exists public.record_loan_payment(uuid, uuid, numeric);

-- Extend the applied loan schema without replacing existing loan, schedule,
-- payment, account, or transaction tables.
begin;

-- Historical dates/durations remain unknown when the old schema did not store them.
alter table public."Loans"
    add column if not exists "DateOfLoan" date,
    add column if not exists "DueDay" integer,
    add column if not exists "DurationMonths" integer,
    add column if not exists "MonthlyAmount" numeric(14,2),
    add column if not exists "MonthlyRequired" boolean;

-- Fill gaps in older loan records using their existing schedules.
update public."Loans" l
set "DueDay" = coalesce(
        l."DueDay",
        (select extract(day from s."DueDate")::integer
         from public."LoanPaymentSchedules" s
         where s."LoanID" = l."LoanID" and s."UserID" = l."UserID"
         order by s."DueDate", s."ScheduleID" limit 1),
        extract(day from l."DateOfLoan")::integer
    ),
    "DurationMonths" = coalesce(
        l."DurationMonths",
        nullif((select count(*)::integer
                from public."LoanPaymentSchedules" s
                where s."LoanID" = l."LoanID" and s."UserID" = l."UserID"), 0)
    ),
    "MonthlyAmount" = coalesce(
        l."MonthlyAmount",
        (select s."AmountDue"
         from public."LoanPaymentSchedules" s
         where s."LoanID" = l."LoanID" and s."UserID" = l."UserID"
         order by s."DueDate", s."ScheduleID" limit 1)
    ),
    "MonthlyRequired" = coalesce(
        l."MonthlyRequired",
        exists (select 1 from public."LoanPaymentSchedules" s
                where s."LoanID" = l."LoanID" and s."UserID" = l."UserID")
    );

alter table public."Loans"
    alter column "MonthlyRequired" set default false,
    alter column "MonthlyRequired" set not null;

-- Loan ownership and data checks
do $$
begin
    if not exists (select 1 from pg_constraint where conrelid = 'public."Loans"'::regclass and conname = 'loans_loan_user_unique') then
        alter table public."Loans" add constraint loans_loan_user_unique unique ("LoanID", "UserID");
    end if;
    if not exists (select 1 from pg_constraint where conrelid = 'public."Loans"'::regclass and conname = 'loans_due_day_check') then
        alter table public."Loans" add constraint loans_due_day_check check ("DueDay" between 1 and 31);
    end if;
    if not exists (select 1 from pg_constraint where conrelid = 'public."Loans"'::regclass and conname = 'loans_duration_months_check') then
        alter table public."Loans" add constraint loans_duration_months_check check ("DurationMonths" > 0);
    end if;
    if not exists (select 1 from pg_constraint where conrelid = 'public."Loans"'::regclass and conname = 'loans_monthly_amount_check') then
        alter table public."Loans" add constraint loans_monthly_amount_check
            check (not "MonthlyRequired" or ("MonthlyAmount" is not null and "MonthlyAmount" > 0));
    end if;
end;
$$;

-- Number the installments for each loan.
alter table public."LoanPaymentSchedules"
    add column if not exists "PeriodNumber" integer;

with numbered_schedules as (
    select "ScheduleID",
           row_number() over (partition by "LoanID" order by "DueDate", "ScheduleID")::integer as period_number
    from public."LoanPaymentSchedules"
)
update public."LoanPaymentSchedules" s
set "PeriodNumber" = n.period_number
from numbered_schedules n
where s."ScheduleID" = n."ScheduleID" and s."PeriodNumber" is null;

alter table public."LoanPaymentSchedules"
    alter column "PeriodNumber" set not null;

create unique index if not exists loan_schedule_period_unique_idx
    on public."LoanPaymentSchedules" ("LoanID", "PeriodNumber");

do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public."LoanPaymentSchedules"'::regclass
          and conname = 'loan_schedules_loan_user_fkey'
    ) then
        alter table public."LoanPaymentSchedules"
            add constraint loan_schedules_loan_user_fkey
            foreign key ("LoanID", "UserID")
            references public."Loans" ("LoanID", "UserID")
            on delete cascade not valid;
    end if;
end;
$$;

do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public."BankAccounts"'::regclass
          and conname = 'bank_accounts_id_user_unique'
    ) then
        alter table public."BankAccounts"
            add constraint bank_accounts_id_user_unique unique ("BankAccountID", "UserID");
    end if;
end;
$$;

-- Link payments to their transaction history.
alter table public."Transactions"
    add column if not exists "TransactionID" uuid default gen_random_uuid();

alter table public."Transactions"
    alter column "TransactionID" set not null;

alter table public."LoanPayments"
    alter column "ScheduleID" drop not null,
    add column if not exists "MonthOfPayment" date,
    add column if not exists "Adjustment" numeric(14,2) not null default 0,
    add column if not exists "TransactionID" uuid;

create unique index if not exists loan_payments_transaction_unique_idx
    on public."LoanPayments" ("TransactionID")
    where "TransactionID" is not null;

update public."LoanPayments" p
set "MonthOfPayment" = date_trunc('month', s."DueDate")::date
from public."LoanPaymentSchedules" s
where p."ScheduleID" = s."ScheduleID"
  and p."LoanID" = s."LoanID"
  and p."UserID" = s."UserID"
  and p."MonthOfPayment" is null;

do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public."LoanPayments"'::regclass
          and conname = 'loan_payments_adjustment_zero_check'
    ) then
        alter table public."LoanPayments"
            add constraint loan_payments_adjustment_zero_check check ("Adjustment" = 0);
    end if;
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public."LoanPayments"'::regclass
          and conname = 'loan_payments_month_matches_schedule_check'
    ) then
        alter table public."LoanPayments"
            add constraint loan_payments_month_matches_schedule_check
            check (("ScheduleID" is null and "MonthOfPayment" is null)
                or ("ScheduleID" is not null and "MonthOfPayment" is not null));
    end if;
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public."LoanPayments"'::regclass
          and conname = 'loan_payments_loan_user_fkey'
    ) then
        alter table public."LoanPayments"
            add constraint loan_payments_loan_user_fkey
            foreign key ("LoanID", "UserID")
            references public."Loans" ("LoanID", "UserID")
            not valid;
    end if;
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public."LoanPayments"'::regclass
          and conname = 'loan_payments_account_user_fkey'
    ) then
        alter table public."LoanPayments"
            add constraint loan_payments_account_user_fkey
            foreign key ("BankAccountID", "UserID")
            references public."BankAccounts" ("BankAccountID", "UserID")
            not valid;
    end if;
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public."LoanPayments"'::regclass
          and conname = 'loan_payments_transaction_fkey'
    ) then
        alter table public."LoanPayments"
            add constraint loan_payments_transaction_fkey
            foreign key ("TransactionID")
            references public."Transactions" ("TransactionID")
            on delete set null not valid;
    end if;
end;
$$;

-- Allow signed-in users to read loans and schedules. The functions below handle writes.
revoke insert, update, delete on public."Loans", public."LoanPaymentSchedules" from authenticated;
grant select on public."Loans", public."LoanPaymentSchedules" to authenticated;

-- Loan creation and payment writes are only available through these
-- authenticated, ownership-checking, atomic database functions.

-- Initial version of loan creation and scheduling
create or replace function public.create_loan_with_schedule(
    p_name text,
    p_original_amount numeric,
    p_monthly_amount numeric,
    p_vendor text,
    p_date_of_loan date,
    p_duration_months integer,
    p_monthly_required boolean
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
                least(
                    v_due_day,
                    extract(day from ((v_month + interval '1 month') - interval '1 day'))::integer
                ) - 1
            );
            insert into public."LoanPaymentSchedules" (
                "UserID", "LoanID", "PeriodNumber", "DueDate", "AmountDue"
            ) values (
                v_user_id, v_loan_id, v_period, v_due_date, p_monthly_amount
            );
        end loop;
    end if;

    return v_loan_id;
end;
$$;

-- Initial version of loan payments
create or replace function public.record_loan_payment(
    p_loan_id uuid,
    p_schedule_id uuid,
    p_bank_account_id uuid,
    p_amount numeric,
    p_payment_date date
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
    v_month_of_payment date;
begin
    if v_user_id is null then raise exception 'Authentication required'; end if;
    if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
        raise exception 'Payment amount must be positive and use no more than two decimal places';
    end if;
    if p_payment_date is null or p_payment_date > current_date then raise exception 'Payment date must be today or earlier'; end if;

    select * into v_loan
    from public."Loans"
    where "LoanID" = p_loan_id and "UserID" = v_user_id
    for update;
    if not found or v_loan."Status" <> 'active' then raise exception 'Active loan not found'; end if;

    if v_loan."MonthlyRequired" then
        if p_schedule_id is null then raise exception 'Select an installment month for this loan'; end if;
        select * into v_schedule
        from public."LoanPaymentSchedules"
        where "ScheduleID" = p_schedule_id and "LoanID" = p_loan_id and "UserID" = v_user_id
        for update;
        if not found then raise exception 'Payment schedule not found for this loan'; end if;
        v_month_of_payment := date_trunc('month', v_schedule."DueDate")::date;
        select coalesce(sum("Amount"), 0) into v_installment_paid
        from public."LoanPayments"
        where "ScheduleID" = p_schedule_id and "LoanID" = p_loan_id and "UserID" = v_user_id;
        if p_amount > v_schedule."AmountDue" - v_installment_paid then
            raise exception 'Payment exceeds the remaining installment amount';
        end if;
    else
        if p_schedule_id is not null then raise exception 'This loan does not have monthly installments'; end if;
        v_month_of_payment := null;
    end if;

    select coalesce(sum("Amount"), 0) into v_loan_paid
    from public."LoanPayments"
    where "LoanID" = p_loan_id and "UserID" = v_user_id;
    if p_amount > v_loan."OriginalAmount" - v_loan_paid then raise exception 'Payment exceeds the remaining loan balance'; end if;

    select * into v_account
    from public."BankAccounts"
    where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id
    for update;
    if not found then raise exception 'Payment account not found'; end if;
    if p_amount > v_account."Balance" then raise exception 'Insufficient account balance'; end if;

    insert into public."LoanPayments" (
        "UserID", "LoanID", "ScheduleID", "BankAccountID", "Amount",
        "PaymentDate", "MonthOfPayment", "Adjustment"
    ) values (
        v_user_id, p_loan_id, p_schedule_id, p_bank_account_id, p_amount,
        p_payment_date, v_month_of_payment, 0
    ) returning "PaymentID" into v_payment_id;

    update public."BankAccounts"
    set "Balance" = "Balance" - p_amount
    where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id;

    insert into public."Transactions" (
        "UserID", "Date", "Payroll", "Sender", "Amount", "Reciever", "Purpose",
        "Transaction", "BankAccountID", "LoanID", "ScheduleID"
    ) values (
        v_user_id, p_payment_date, null, v_account."Name", p_amount, v_loan."Vendor",
        'Loan payment: ' || v_loan."Name", 'Loan', p_bank_account_id, p_loan_id, p_schedule_id
    ) returning "TransactionID" into v_transaction_id;

    update public."LoanPayments"
    set "TransactionID" = v_transaction_id
    where "PaymentID" = v_payment_id and "UserID" = v_user_id;

    if v_loan."OriginalAmount" - v_loan_paid - p_amount <= 0 then
        update public."Loans" set "Status" = 'closed'
        where "LoanID" = p_loan_id and "UserID" = v_user_id;
    end if;

    return v_payment_id;
end;
$$;

-- Initial version of payroll deposits
create or replace function public.record_payroll_transaction(
    p_bank_account_id uuid,
    p_amount numeric,
    p_date date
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
    if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
        raise exception 'Payroll amount must be positive and use no more than two decimal places';
    end if;
    if p_date is null or p_date > current_date then raise exception 'Payroll date must be today or earlier'; end if;

    select * into v_account
    from public."BankAccounts"
    where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id
    for update;
    if not found then raise exception 'Payroll destination account not found'; end if;

    if extract(day from p_date) >= 26 or extract(day from p_date) <= 10 then
        v_payroll := 1;
    else
        v_payroll := 2;
    end if;

    update public."BankAccounts"
    set "Balance" = "Balance" + p_amount
    where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id;

    insert into public."Transactions" (
        "UserID", "Date", "Payroll", "Sender", "Amount", "Reciever", "Purpose",
        "Transaction", "BankAccountID"
    ) values (
        v_user_id, p_date, v_payroll, 'Payroll', p_amount, v_account."Name",
        'Payroll deposit', 'Payroll', p_bank_account_id
    ) returning "TransactionID" into v_transaction_id;

    return v_transaction_id;
end;
$$;

-- Permissions for these initial functions
revoke all on function public.create_loan_with_schedule(text, numeric, numeric, text, date, integer, boolean) from public;
grant execute on function public.create_loan_with_schedule(text, numeric, numeric, text, date, integer, boolean) to authenticated;
revoke all on function public.record_loan_payment(uuid, uuid, uuid, numeric, date) from public;
grant execute on function public.record_loan_payment(uuid, uuid, uuid, numeric, date) to authenticated;
revoke all on function public.record_payroll_transaction(uuid, numeric, date) from public;
grant execute on function public.record_payroll_transaction(uuid, numeric, date) to authenticated;

commit;


-- ============================================================================
-- Expense Queries and Expense Migration
-- Source: Database/expenses_migration.sql
-- ============================================================================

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

-- Record an expense paid in cash or through a bank account.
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


-- ============================================================================
-- Transaction, Bank, Payroll Queries and RPC Functions
-- Source: Database/transactions_migration.sql
-- ============================================================================

-- Apply after loans_migration.sql and expenses_migration.sql.
-- Transaction writes use authenticated RPCs so balance changes and history rows
-- are committed together.
begin;

-- Account and transaction fields for the current forms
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

-- Check for existing duplicate names before adding unique indexes.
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

-- Classify transaction rows that predate the Type column.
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

-- Replace the earlier versions with functions that accept an operation ID.
drop function if exists public.create_loan_with_schedule(text, numeric, numeric, text, date, integer, boolean);
drop function if exists public.record_loan_payment(uuid, uuid, uuid, numeric, date);
drop function if exists public.record_payroll_transaction(uuid, numeric, date);
drop function if exists public.record_expense_transaction(numeric, date, text, text, text, text, uuid, text);

-- Loan category update | Start
alter table public."Loans" add column if not exists "Category" text;
drop function if exists public.create_loan_with_schedule(text, numeric, numeric, text, date, integer, boolean, uuid);

-- Loans | Create the loan and its scheduled installments.
create or replace function public.create_loan_with_schedule(
    p_name text,
    p_original_amount numeric,
    p_monthly_amount numeric,
    p_vendor text,
    p_category text,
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
    if p_category is null or trim(p_category) not in (
        'Personal Loan', 'Salary Loan', 'Housing Loan', 'Auto Loan', 'Motorcycle Loan',
        'Credit Card', 'Buy Now, Pay Later', 'Gadget Loan', 'Appliance Loan',
        'Business Loan', 'Emergency Loan', 'Educational Loan', 'Informal Loan', 'Others'
    ) then raise exception 'Select a loan category'; end if;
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
        "UserID", "Name", "Type", "Vendor", "Category", "OriginalAmount", "Status",
        "DateOfLoan", "DueDay", "DurationMonths", "MonthlyAmount", "MonthlyRequired"
    ) values (
        v_user_id, trim(p_name), case when p_monthly_required then 'Installment' else 'Flexible' end,
        trim(p_vendor), trim(p_category), p_original_amount, 'active', p_date_of_loan, v_due_day,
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

revoke all on function public.create_loan_with_schedule(text, numeric, numeric, text, text, date, integer, boolean, uuid) from public;
grant execute on function public.create_loan_with_schedule(text, numeric, numeric, text, text, date, integer, boolean, uuid) to authenticated;
-- Loan category update | End

-- Loan payment | Record the payment and update the funding account.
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

-- Payroll | Deposit income into the selected account.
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

-- Expenses | Record the expense and any bank withdrawal together.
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

-- Banks | Create an account and record the opening balance.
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

-- Bank transfer | Move funds and record both accounts in the history.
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

-- Permissions for the functions called by the current pages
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

-- ============================================================================
-- Other Required SQL Fixes: remove obsolete loan RPC overloads
-- ============================================================================
-- Remove legacy overloads so PostgREST cannot select an ambiguous candidate.
DROP FUNCTION IF EXISTS public.create_loan_with_schedule(date, integer, numeric, numeric, text, numeric, text);
DROP FUNCTION IF EXISTS public.create_loan_with_schedule(text, numeric, numeric, text, date, integer, boolean);
