-- iSave | Calendar payments for recurring monthly bills
-- A payment belongs to one due date, even when paid early or late.
create table public."MonthlyBillPayments" (
    "TransactionID" uuid primary key references public."Transactions" ("TransactionID"),
    "UserID" uuid not null references auth.users (id) on delete cascade,
    "BillID" uuid not null references public."MonthlyBills" ("BillID"),
    "DueDate" date not null check (isfinite("DueDate")),
    "PaymentDate" date not null check (isfinite("PaymentDate")),
    "Amount" numeric(14,2) not null check ("Amount" > 0 and "Amount" <> 'NaN'::numeric),
    created_at timestamptz not null default now(),
    unique ("BillID", "DueDate")
);

create index monthly_bill_payments_user_due_idx
    on public."MonthlyBillPayments" ("UserID", "DueDate");

alter table public."MonthlyBillPayments" enable row level security;
revoke all on public."MonthlyBillPayments" from public, anon, authenticated;
grant select on public."MonthlyBillPayments" to authenticated;
create policy "Users read their own monthly bill payments"
    on public."MonthlyBillPayments" for select to authenticated
    using ("UserID" = (select auth.uid()));

-- Only the payment function may write to the history.
create schema if not exists private;
grant usage on schema private to authenticated;

create function private.record_monthly_bill_payment(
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
    v_transaction_id := public.record_expense_transaction(
        p_amount, p_payment_date, v_bill."Category", 'Monthly bill', v_bill."Name",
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

create function public.record_monthly_bill_payment(
    p_bill_id uuid,
    p_due_date date,
    p_payment_date date,
    p_amount numeric,
    p_bank_account_id uuid
) returns uuid
language sql
security invoker
set search_path = ''
as $$
    select private.record_monthly_bill_payment(
        p_bill_id, p_due_date, p_payment_date, p_amount, p_bank_account_id
    );
$$;

revoke all on function private.record_monthly_bill_payment(uuid, date, date, numeric, uuid) from public, anon;
revoke all on function public.record_monthly_bill_payment(uuid, date, date, numeric, uuid) from public, anon;
grant execute on function private.record_monthly_bill_payment(uuid, date, date, numeric, uuid) to authenticated;
grant execute on function public.record_monthly_bill_payment(uuid, date, date, numeric, uuid) to authenticated;
notify pgrst, 'reload schema';
