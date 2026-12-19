-- Replace the expense RPC and its callers before retiring the redundant definition.
set local lock_timeout = '4s';

create function private.record_expense_transaction(
    p_amount numeric,
    p_date date,
    p_category text,
    p_expense_name text,
    p_payment_source text,
    p_bank_account_id uuid,
    p_notes text,
    p_operation_id uuid
) returns uuid
language plpgsql
security definer
set search_path = ''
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
        "UserID", "Date", "Payroll", "Sender", "Amount", "Reciever",
        "Transaction", "BankAccountID", "Category",
        "ExpenseName", "PaymentSource", "Notes", "Type", "OperationID"
    ) values (
        v_user_id, p_date, null, v_sender, p_amount, trim(p_expense_name),
        trim(p_expense_name), p_bank_account_id,
        trim(p_category), trim(p_expense_name),
        p_payment_source, nullif(trim(p_notes), ''), 'Expenses', p_operation_id
    ) returning "TransactionID" into v_transaction_id;
    return v_transaction_id;
end;
$$;

create function public.record_expense_transaction(
    p_amount numeric,
    p_date date,
    p_category text,
    p_expense_name text,
    p_payment_source text,
    p_bank_account_id uuid,
    p_notes text,
    p_operation_id uuid
) returns uuid
language sql security invoker set search_path = ''
as $$
    select private.record_expense_transaction(
        p_amount, p_date, p_category, p_expense_name, p_payment_source,
        p_bank_account_id, p_notes, p_operation_id
    );
$$;

revoke all on function private.record_expense_transaction(numeric, date, text, text, text, uuid, text, uuid) from public, anon;
revoke all on function public.record_expense_transaction(numeric, date, text, text, text, uuid, text, uuid) from public, anon;
grant execute on function private.record_expense_transaction(numeric, date, text, text, text, uuid, text, uuid) to authenticated, service_role;
grant execute on function public.record_expense_transaction(numeric, date, text, text, text, uuid, text, uuid) to authenticated, service_role;

create or replace function private.record_monthly_bill_payment(
    p_bill_id uuid,
    p_due_date date,
    p_payment_date date,
    p_amount numeric,
    p_bank_account_id uuid
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user_id uuid := auth.uid();
    v_bill public."MonthlyBills"%rowtype;
    v_month_start date;
    v_expected_date date;
    v_transaction_id uuid;
begin
    if v_user_id is null then raise exception 'Authentication required'; end if;
    if p_due_date is null or not isfinite(p_due_date) then raise exception 'Invalid due date'; end if;
    if p_payment_date is null or not isfinite(p_payment_date)
       or p_payment_date > (now() at time zone 'Asia/Manila')::date then
        raise exception 'Payment date must be today or earlier';
    end if;
    if p_amount is null or p_amount not between 0.01 and 999999999999.99
       or p_amount <> round(p_amount, 2) then
        raise exception 'Enter a positive amount with at most two decimal places';
    end if;

    -- Serialize clicks and retries before any expense or withdrawal is recorded.
    select * into v_bill from public."MonthlyBills"
    where "BillID" = p_bill_id and "UserID" = v_user_id for update;
    if not found then raise exception 'Monthly bill not found'; end if;
    if v_bill."Amount" is not null and v_bill."Amount" <> p_amount then
        raise exception 'Payment must match the fixed monthly amount';
    end if;

    v_month_start := date_trunc('month', p_due_date::timestamp)::date;
    v_expected_date := least(
        v_month_start + (extract(day from v_bill."Date")::integer - 1),
        (v_month_start + interval '1 month')::date - 1
    );
    if p_due_date < v_bill."Date" or p_due_date <> v_expected_date then
        raise exception 'This bill is not due on the selected date';
    end if;

    select "TransactionID" into v_transaction_id from public."MonthlyBillPayments"
    where "UserID" = v_user_id and "BillID" = p_bill_id and "DueDate" = p_due_date;
    if found then
        raise exception 'This bill has already been paid for the selected month' using errcode = '23505';
    end if;

    -- Reuse expense validation, account ownership checks and balance updates.
    v_transaction_id := private.record_expense_transaction(
        p_amount, p_payment_date, v_bill."Category", v_bill."Name",
        case when p_bank_account_id is null then 'Cash' else 'Bank / E-Wallet' end,
        p_bank_account_id, v_bill."Vendor" || ' | Due ' || p_due_date::text, gen_random_uuid()
    );
    insert into public."MonthlyBillPayments" (
        "TransactionID", "UserID", "BillID", "DueDate", "PaymentDate", "Amount"
    ) values (
        v_transaction_id, v_user_id, p_bill_id, p_due_date, p_payment_date, p_amount
    );
    return v_transaction_id;
end;
$$;

create or replace function private.record_loan_payment(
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
        "ExpenseName", "PaymentSource", "Type", "OperationID"
    ) values (
        v_user_id, p_payment_date, null, v_account."Name", p_amount, v_loan."Vendor",
        'Loan payment: ' || v_loan."Name", 'Pay Loan: ' || v_loan."Name",
        p_bank_account_id, p_loan_id, p_schedule_id, 'Pay Loan',
        v_loan."Name", v_account."Name", 'Expenses', p_operation_id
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

drop function public.record_expense_transaction(numeric, date, text, text, text, text, uuid, text, uuid);

-- The old expense RPC also wrote the definition verbatim into Purpose.
-- Only clear those generated duplicates, preserving independent purposes and loan details.
lock table public."Transactions" in access exclusive mode;
update public."Transactions"
set "Purpose" = null
where "Type" = 'Expenses'
  and "LoanID" is null
  and "OperationID" is not null
  and "Transaction" = "ExpenseName"
  and "Purpose" = "CategoryDefinition";

alter table public."Transactions" drop column "CategoryDefinition";
notify pgrst, 'reload schema';
