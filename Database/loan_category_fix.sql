-- iSave | Run this entire file in the Supabase SQL Editor for the existing project.
begin;

alter table public."Loans" add column if not exists "Category" text;
drop function if exists public.create_loan_with_schedule(text, numeric, numeric, text, date, integer, boolean, uuid);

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

revoke all on function public.create_loan_with_schedule(text, numeric, numeric, text, text, date, integer, boolean, uuid) from public, anon;
grant execute on function public.create_loan_with_schedule(text, numeric, numeric, text, text, date, integer, boolean, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

-- Verify the installed function without creating a loan.
select pg_get_function_arguments('public.create_loan_with_schedule(text, numeric, numeric, text, text, date, integer, boolean, uuid)'::regprocedure) as loan_parameters;
