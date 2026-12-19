-- Loan registration v2. Null terms preserve the original behavior for existing rows.
alter table public."Loans"
    add column "LoanSource" text check ("LoanSource" in ('new', 'existing')),
    add column "BankAccountID" uuid references public."BankAccounts" ("BankAccountID"),
    add column "InterestRate" numeric(12,4),
    add column "Fees" jsonb,
    add column "TotalFees" numeric(14,2),
    add column "NetProceeds" numeric(14,2),
    add column "TotalPayable" numeric(14,2),
    add column "MonthsCompleted" integer,
    add column "PreviouslyPaid" numeric(14,2),
    add column "OperationID" uuid;

create unique index loans_user_operation_idx on public."Loans" ("UserID", "OperationID")
    where "OperationID" is not null;
create index loans_bank_idx on public."Loans" ("BankAccountID");

-- The old signature accepted a client-computed installment and posted principal as an expense.
drop function public.create_loan_with_schedule(text, numeric, numeric, text, text, date, integer, boolean, uuid);

create function private.create_loan_with_schedule(
    p_name text, p_original_amount numeric, p_interest_rate numeric, p_vendor text, p_category text,
    p_date_of_loan date, p_duration_months integer, p_monthly_required boolean, p_operation_id uuid,
    p_source text, p_bank_account_id uuid, p_months_completed integer, p_fees jsonb
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
    v_user_id uuid := auth.uid();
    v_loan_id uuid;
    v_account_name text;
    v_fee record;
    v_value numeric;
    v_deducted numeric := 0;
    v_financed numeric := 0;
    v_net numeric;
    v_total numeric;
    v_paid numeric;
    v_due_day integer;
begin
    if v_user_id is null then raise exception 'Authentication required'; end if;
    if p_operation_id is null then raise exception 'Request identifier is required'; end if;

    -- Imports have no transaction. Use the loan itself as the receipt for retries.
    select "LoanID" into v_loan_id from public."Loans"
    where "UserID" = v_user_id and "OperationID" = p_operation_id;
    if found then return v_loan_id; end if;

    if p_source is null or p_source not in ('new', 'existing') then raise exception 'Choose a loan type'; end if;
    if p_source = 'new' and p_bank_account_id is null then raise exception 'Choose a receiving account'; end if;
    if p_name is null or length(trim(p_name)) not between 1 and 100 then raise exception 'Enter a loan name'; end if;
    if p_vendor is null or length(trim(p_vendor)) not between 1 and 100 then raise exception 'Enter a vendor'; end if;
    if p_category is null or trim(p_category) not in (
        'Personal Loan', 'Salary Loan', 'Housing Loan', 'Auto Loan', 'Motorcycle Loan',
        'Credit Card', 'Buy Now, Pay Later', 'Gadget Loan', 'Appliance Loan',
        'Business Loan', 'Emergency Loan', 'Educational Loan', 'Informal Loan', 'Others'
    ) then raise exception 'Select a loan category'; end if;
    if p_original_amount is null or p_original_amount not between 0.01 and 999999999999.99
        or p_original_amount <> round(p_original_amount, 2) then raise exception 'Invalid principal'; end if;
    if p_interest_rate is null or p_interest_rate not between 0 and 99999999.9999
        or p_interest_rate <> round(p_interest_rate, 4) then raise exception 'Invalid monthly interest rate'; end if;
    if p_date_of_loan is null or not isfinite(p_date_of_loan)
        or p_date_of_loan > (now() at time zone 'Asia/Manila')::date then
        raise exception 'Loan date must be today or earlier';
    end if;
    if p_duration_months is null or p_duration_months not between 1 and 1200 then
        raise exception 'Enter a duration between 1 and 1200 months';
    end if;
    if p_monthly_required is null then raise exception 'Choose whether monthly payments are required'; end if;
    if p_months_completed is null or p_months_completed not between 0 and p_duration_months
        or (p_source = 'new' and p_months_completed <> 0) then raise exception 'Invalid completed months'; end if;

    if jsonb_typeof(p_fees) is distinct from 'object' then raise exception 'Invalid fees'; end if;
    for v_fee in select key, value from jsonb_each(p_fees) loop
        if v_fee.key not in ('processing', 'insurance', 'stamps', 'other')
            or jsonb_typeof(v_fee.value->'value') is distinct from 'number'
            or coalesce(v_fee.value->>'unit', '') not in ('peso', 'percent')
            or coalesce(v_fee.value->>'mode', '') not in ('upfront', 'financed') then
            raise exception 'Invalid fee options';
        end if;
        v_value := (v_fee.value->>'value')::numeric;
        if v_value not between 0.01 and 999999999999.99 or v_value <> round(v_value, 2) then
            raise exception 'Enter a positive fee with up to two decimal places';
        end if;
        if v_fee.value->>'unit' = 'percent' then
            v_value := round(p_original_amount * v_value / 100, 2);
        end if;
        if v_value < 0.01 then raise exception 'A fee must be at least one centavo'; end if;
        if v_fee.value->>'mode' = 'upfront' then
            v_deducted := v_deducted + v_value;
        else
            v_financed := v_financed + v_value;
        end if;
    end loop;

    v_net := p_original_amount - v_deducted;
    v_total := p_original_amount + round(p_original_amount * p_interest_rate * p_duration_months / 100, 2)
        + v_financed;
    if v_net <= 0 then raise exception 'Upfront fees must be less than the loan amount'; end if;
    if v_total > 999999999999.99 or v_total < p_duration_months * 0.01 then
        raise exception 'Check the total payable and number of months';
    end if;
    v_paid := round((v_total * p_months_completed)::numeric(32,12) / p_duration_months, 2);
    v_due_day := extract(day from p_date_of_loan)::integer;

    if p_bank_account_id is not null then
        select "Name" into v_account_name from public."BankAccounts"
        where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id for update;
        if not found then raise exception 'Receiving account not found'; end if;
    end if;

    insert into public."Loans" (
        "UserID", "Name", "Type", "Vendor", "Category", "OriginalAmount", "Status",
        "DateOfLoan", "DueDay", "DurationMonths", "MonthlyAmount", "MonthlyRequired",
        "LoanSource", "BankAccountID", "InterestRate", "Fees", "TotalFees", "NetProceeds",
        "TotalPayable", "MonthsCompleted", "PreviouslyPaid", "OperationID"
    ) values (
        v_user_id, trim(p_name), case when p_monthly_required then 'Installment' else 'Flexible' end,
        trim(p_vendor), trim(p_category), p_original_amount, case when v_total = v_paid then 'closed' else 'active' end,
        p_date_of_loan, v_due_day, p_duration_months, round((v_total)::numeric(32,12) / p_duration_months, 2), p_monthly_required,
        p_source, p_bank_account_id, p_interest_rate, p_fees, v_deducted + v_financed, v_net,
        v_total, p_months_completed, v_paid, p_operation_id
    ) on conflict ("UserID", "OperationID") where "OperationID" is not null do nothing
    returning "LoanID" into v_loan_id;
    if not found then
        select "LoanID" into strict v_loan_id from public."Loans"
        where "UserID" = v_user_id and "OperationID" = p_operation_id;
        return v_loan_id;
    end if;

    -- Round cumulative shares so installments and imported months sum exactly to the agreed total.
    if p_monthly_required then
        insert into public."LoanPaymentSchedules" (
            "UserID", "LoanID", "PeriodNumber", "DueDate", "AmountDue"
        )
        select v_user_id, v_loan_id, period, (p_date_of_loan + make_interval(months => period))::date,
            round((v_total * period)::numeric(32,12) / p_duration_months, 2)
            - round((v_total * (period - 1))::numeric(32,12) / p_duration_months, 2)
        from generate_series(1, p_duration_months) as months(period);
    end if;

    if p_source = 'new' then
        update public."BankAccounts" set "Balance" = "Balance" + v_net
        where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id;
        insert into public."Transactions" (
            "UserID", "Date", "Sender", "Amount", "Reciever", "Purpose", "Transaction", "LoanID",
            "Category", "Type", "OperationID", "BankAccountID", "PaymentSource"
        ) values (
            v_user_id, p_date_of_loan, trim(p_vendor), v_net, v_account_name, 'Loan proceeds: ' || trim(p_name),
            'Loan Proceeds: ' || trim(p_name), v_loan_id, 'Loan Proceeds', 'Loan Proceeds',
            p_operation_id, p_bank_account_id, v_account_name
        );
    end if;
    return v_loan_id;
end;
$$;

-- Payment history remains unchanged. Imported months are settled without a synthetic bank debit.
create function private.record_loan_payment(
    p_loan_id uuid, p_schedule_id uuid, p_bank_account_id uuid,
    p_amount numeric, p_payment_date date, p_operation_id uuid
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
    v_payable numeric;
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

    if p_amount is null or p_amount not between 0.01 and 999999999999.99 or p_amount <> round(p_amount, 2) then
        raise exception 'Payment amount must be positive and use no more than two decimal places';
    end if;
    if p_payment_date is null or p_payment_date > (now() at time zone 'Asia/Manila')::date then raise exception 'Payment date must be today or earlier'; end if;

    select * into v_loan from public."Loans"
    where "LoanID" = p_loan_id and "UserID" = v_user_id for update;
    if not found or v_loan."Status" <> 'active' then raise exception 'Active loan not found'; end if;

    v_payable := coalesce(v_loan."TotalPayable", v_loan."OriginalAmount") - coalesce(v_loan."PreviouslyPaid", 0);
    if v_loan."MonthlyRequired" then
        if p_schedule_id is null then raise exception 'Select an installment month for this loan'; end if;
        select * into v_schedule from public."LoanPaymentSchedules"
        where "ScheduleID" = p_schedule_id and "LoanID" = p_loan_id and "UserID" = v_user_id for update;
        if not found then raise exception 'Payment schedule not found for this loan'; end if;
        if v_schedule."PeriodNumber" <= coalesce(v_loan."MonthsCompleted", 0) then
            raise exception 'This installment was paid before registration';
        end if;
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
    if p_amount > v_payable - v_loan_paid then raise exception 'Payment exceeds the remaining loan balance'; end if;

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

    if v_payable - v_loan_paid - p_amount <= 0 then
        update public."Loans" set "Status" = 'closed'
        where "LoanID" = p_loan_id and "UserID" = v_user_id;
    end if;

    return v_payment_id;
end;
$$;

-- Keep the API in public and privilege-bearing implementations in the private schema.
create or replace function public.create_loan_with_schedule(
    p_name text, p_original_amount numeric, p_interest_rate numeric, p_vendor text, p_category text,
    p_date_of_loan date, p_duration_months integer, p_monthly_required boolean, p_operation_id uuid,
    p_source text, p_bank_account_id uuid, p_months_completed integer, p_fees jsonb
) returns uuid
language sql security invoker set search_path = ''
as $$
    select private.create_loan_with_schedule(
        p_name, p_original_amount, p_interest_rate, p_vendor, p_category,
        p_date_of_loan, p_duration_months, p_monthly_required, p_operation_id,
        p_source, p_bank_account_id, p_months_completed, p_fees
    );
$$;

revoke all on function private.create_loan_with_schedule(text, numeric, numeric, text, text, date, integer, boolean, uuid, text, uuid, integer, jsonb) from public, anon;
revoke all on function public.create_loan_with_schedule(text, numeric, numeric, text, text, date, integer, boolean, uuid, text, uuid, integer, jsonb) from public, anon;
grant execute on function private.create_loan_with_schedule(text, numeric, numeric, text, text, date, integer, boolean, uuid, text, uuid, integer, jsonb) to authenticated, service_role;
grant execute on function public.create_loan_with_schedule(text, numeric, numeric, text, text, date, integer, boolean, uuid, text, uuid, integer, jsonb) to authenticated, service_role;

create or replace function public.record_loan_payment(
    p_loan_id uuid, p_schedule_id uuid, p_bank_account_id uuid,
    p_amount numeric, p_payment_date date, p_operation_id uuid
) returns uuid
language sql security invoker set search_path = ''
as $$
    select private.record_loan_payment(
        p_loan_id, p_schedule_id, p_bank_account_id, p_amount, p_payment_date, p_operation_id
    );
$$;

revoke all on function private.record_loan_payment(uuid, uuid, uuid, numeric, date, uuid) from public, anon;
revoke all on function public.record_loan_payment(uuid, uuid, uuid, numeric, date, uuid) from public, anon;
grant execute on function private.record_loan_payment(uuid, uuid, uuid, numeric, date, uuid) to authenticated, service_role;
grant execute on function public.record_loan_payment(uuid, uuid, uuid, numeric, date, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
