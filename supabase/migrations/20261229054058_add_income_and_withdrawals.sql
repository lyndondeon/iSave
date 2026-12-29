-- iSave v1.3.0. No backfill, changes to existing rows or triggers.
-- Each detail row extends one history entry. Amount, account, date and notes live in Transactions.
set local lock_timeout = '3s';

-- These two existing RPCs validate against current_date. Scope the calendar
-- setting to the function call, matching bill and loan payment dates.
alter function public.record_bank_transfer(uuid,uuid,numeric,date,text,uuid) set timezone to 'Asia/Manila';
alter function public.record_payroll_transaction(uuid,numeric,date,text,uuid) set timezone to 'Asia/Manila';

create table public."IncomeDetails" (
    "TransactionID" uuid primary key references public."Transactions" ("TransactionID") on delete cascade,
    "UserID" uuid not null references auth.users (id) on delete cascade,
    "Source" text not null check ("Source" in
        ('Freelance work', 'Business sales', 'Interest', 'Dividends', 'Gifts', 'Other income')),
    "ReceivedFrom" text check (length("ReceivedFrom") between 1 and 120)
);

create table public."WithdrawalDetails" (
    "TransactionID" uuid primary key references public."Transactions" ("TransactionID") on delete cascade,
    "UserID" uuid not null references auth.users (id) on delete cascade,
    "Method" text not null check ("Method" in ('ATM', 'Over the counter', 'Cash-out agent')),
    "Location" text check (length("Location") between 1 and 120),
    "Fee" numeric(14,2) not null default 0 check ("Fee" >= 0),
    "FeeTransactionID" uuid unique references public."Transactions" ("TransactionID"),
    check (("Fee" > 0) = ("FeeTransactionID" is not null))
);

create index income_details_user_idx on public."IncomeDetails" ("UserID");
create index withdrawal_details_user_idx on public."WithdrawalDetails" ("UserID");
alter table public."IncomeDetails" enable row level security;
alter table public."WithdrawalDetails" enable row level security;
revoke all on public."IncomeDetails", public."WithdrawalDetails" from public, anon, authenticated;
grant select on public."IncomeDetails", public."WithdrawalDetails" to authenticated;
create policy "Read own income" on public."IncomeDetails"
    for select to authenticated using ("UserID" = (select auth.uid()));
create policy "Read own withdrawals" on public."WithdrawalDetails"
    for select to authenticated using ("UserID" = (select auth.uid()));

-- The client never writes balances, history or details separately.
create function private.record_income(
    p_source text, p_received_from text, p_amount numeric, p_date date,
    p_bank_account_id uuid, p_notes text, p_operation_id uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
    owner_id uuid := auth.uid();
    payer text := nullif(btrim(p_received_from), '');
    note text := nullif(btrim(p_notes), '');
    destination text := 'Cash';
    txn uuid;
begin
    if owner_id is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
    if p_operation_id is null then raise exception 'Request identifier is required.'; end if;
    if p_source is null or p_source not in
        ('Freelance work', 'Business sales', 'Interest', 'Dividends', 'Gifts', 'Other income') then
        raise exception 'Select an income source.';
    end if;
    if length(payer) > 120 or length(note) > 2000 then raise exception 'Income details are too long.'; end if;
    if p_date is null or not isfinite(p_date) or p_date > (now() at time zone 'Asia/Manila')::date then
        raise exception 'Choose today or an earlier date.';
    end if;
    if p_amount is null or p_amount not between 0.01 and 999999999999.99 or p_amount <> round(p_amount, 2) then
        raise exception 'Enter a positive amount with at most two decimal places.';
    end if;

    -- Concurrent retries wait for the first request and return its receipt.
    perform pg_advisory_xact_lock(hashtextextended(owner_id::text || p_operation_id::text, 0));
    select t."TransactionID" into txn from public."Transactions" t
        join public."IncomeDetails" i using ("TransactionID", "UserID")
        where t."UserID" = owner_id and t."OperationID" = p_operation_id
          and t."BankAccountID" is not distinct from p_bank_account_id and t."Amount" = p_amount
          and t."Date" = p_date and t."Notes" is not distinct from note
          and i."Source" = p_source and i."ReceivedFrom" is not distinct from payer;
    if found then return txn; end if;

    if p_bank_account_id is not null then
        update public."BankAccounts" set "Balance" = "Balance" + p_amount
        where "BankAccountID" = p_bank_account_id and "UserID" = owner_id
        returning "Name" into destination;
        if not found then raise exception 'Receiving account unavailable.'; end if;
    end if;
    insert into public."Transactions" (
        "UserID", "Date", "Sender", "Amount", "Reciever", "Transaction", "Category",
        "BankAccountID", "Type", "PaymentSource", "Notes", "OperationID"
    ) values (
        owner_id, p_date, coalesce(payer, p_source), p_amount, destination,
        concat_ws(' · ', p_source, payer), p_source, p_bank_account_id, 'Income',
        case when p_bank_account_id is null then 'Cash' else 'Bank / E-Wallet' end, note, p_operation_id
    ) returning "TransactionID" into txn;
    insert into public."IncomeDetails" ("TransactionID", "UserID", "Source", "ReceivedFrom")
    values (txn, owner_id, p_source, payer);
    return txn;
end;
$$;

create function private.record_withdrawal(
    p_bank_account_id uuid, p_date date, p_method text, p_location text,
    p_amount numeric, p_fee numeric, p_operation_id uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
    owner_id uuid := auth.uid();
    place text := nullif(btrim(p_location), '');
    account_name text;
    vendor text;
    txn uuid;
    fee_txn uuid;
begin
    if owner_id is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
    if p_operation_id is null then raise exception 'Request identifier is required.'; end if;
    if p_method is null or p_method not in ('ATM', 'Over the counter', 'Cash-out agent') then
        raise exception 'Select a withdrawal method.';
    end if;
    if length(place) > 120 then raise exception 'Withdrawal location is too long.'; end if;
    if p_date is null or not isfinite(p_date) or p_date > (now() at time zone 'Asia/Manila')::date then
        raise exception 'Choose today or an earlier date.';
    end if;
    if p_amount is null or p_amount not between 0.01 and 999999999999.99 or p_amount <> round(p_amount, 2)
       or p_fee is null or p_fee not between 0 and 999999999999.99 or p_fee <> round(p_fee, 2) then
        raise exception 'Check the cash amount and fee. Use at most two decimal places.';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(owner_id::text || p_operation_id::text, 0));
    select t."TransactionID" into txn from public."Transactions" t
        join public."WithdrawalDetails" w using ("TransactionID", "UserID")
        where t."UserID" = owner_id and t."OperationID" = p_operation_id
          and t."BankAccountID" = p_bank_account_id and t."Amount" = p_amount and t."Date" = p_date
          and w."Method" = p_method and w."Location" is not distinct from place and w."Fee" = p_fee;
    if found then return txn; end if;

    update public."BankAccounts" set "Balance" = "Balance" - (p_amount + p_fee)
    where "BankAccountID" = p_bank_account_id and "UserID" = owner_id and "Balance" >= p_amount + p_fee
    returning "Name", coalesce(nullif(btrim("Vendor"), ''), "Name") into account_name, vendor;
    if not found then raise exception 'Account unavailable or insufficient balance including fees.'; end if;

    insert into public."Transactions" (
        "UserID", "Date", "Sender", "Amount", "Reciever", "Transaction", "Category",
        "BankAccountID", "Type", "PaymentSource", "Purpose", "OperationID"
    ) values (
        owner_id, p_date, account_name, p_amount, 'Cash', 'Withdraw from ' || account_name, 'Withdrawal',
        p_bank_account_id, 'Transfer', account_name, concat_ws(' · ', p_method, place), p_operation_id
    ) returning "TransactionID" into txn;

    -- Moving money to cash is neutral. Only the bank fee counts as an expense.
    if p_fee > 0 then
        insert into public."Transactions" (
            "UserID", "Date", "Sender", "Amount", "Reciever", "Transaction", "Category",
            "ExpenseName", "BankAccountID", "Type", "PaymentSource", "OperationID"
        ) values (
            owner_id, p_date, account_name, p_fee, vendor, 'Withdrawal Fee · ' || vendor, 'Withdrawal Fee',
            vendor, p_bank_account_id, 'Expenses', 'Bank / E-Wallet', gen_random_uuid()
        ) returning "TransactionID" into fee_txn;
    end if;
    insert into public."WithdrawalDetails" ("TransactionID", "UserID", "Method", "Location", "Fee", "FeeTransactionID")
    values (txn, owner_id, p_method, place, p_fee, fee_txn);
    return txn;
end;
$$;

create function public.record_income(
    p_source text, p_received_from text, p_amount numeric, p_date date,
    p_bank_account_id uuid, p_notes text, p_operation_id uuid
) returns uuid language sql security invoker set search_path = '' as $$
    select private.record_income($1, $2, $3, $4, $5, $6, $7);
$$;
create function public.record_withdrawal(
    p_bank_account_id uuid, p_date date, p_method text, p_location text,
    p_amount numeric, p_fee numeric, p_operation_id uuid
) returns uuid language sql security invoker set search_path = '' as $$
    select private.record_withdrawal($1, $2, $3, $4, $5, $6, $7);
$$;

revoke all on function private.record_income(text,text,numeric,date,uuid,text,uuid),
    public.record_income(text,text,numeric,date,uuid,text,uuid),
    private.record_withdrawal(uuid,date,text,text,numeric,numeric,uuid),
    public.record_withdrawal(uuid,date,text,text,numeric,numeric,uuid) from public, anon, authenticated;
grant execute on function private.record_income(text,text,numeric,date,uuid,text,uuid),
    public.record_income(text,text,numeric,date,uuid,text,uuid),
    private.record_withdrawal(uuid,date,text,text,numeric,numeric,uuid),
    public.record_withdrawal(uuid,date,text,text,numeric,numeric,uuid) to authenticated;
