-- Keep the existing Bank Transfer API and receipts. Cash now has two explicit directions.
set local lock_timeout = '3s';

create function private.record_bank_transfer(
    p_source_account_id uuid, p_destination_account_id uuid, p_amount numeric,
    p_date date, p_purpose text, p_operation_id uuid
) returns uuid language plpgsql security definer set search_path = '' set timezone = 'Asia/Manila' as $$
declare
    v_user_id uuid := auth.uid();
    v_source public."BankAccounts"%rowtype;
    v_destination public."BankAccounts"%rowtype;
    v_transaction_id uuid;
begin
    if v_user_id is null then raise exception 'Authentication required'; end if;
    if p_operation_id is null then raise exception 'Request identifier is required'; end if;
    if private.cash_account_id() in (p_source_account_id, p_destination_account_id) then
        raise exception 'Use Withdraw/Deposit for cash. Bank Transfer only accepts banks and e-wallets.';
    end if;
    select "TransactionID" into v_transaction_id from public."Transactions"
    where "UserID" = v_user_id and "OperationID" = p_operation_id;
    if found then return v_transaction_id; end if;
    if p_source_account_id is null or p_destination_account_id is null
        or p_source_account_id = p_destination_account_id then
        raise exception 'Choose different source and destination accounts';
    end if;
    if p_amount is null or p_amount not between 0.01 and 999999999999.99 or p_amount <> round(p_amount, 2) then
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

create or replace function public.record_bank_transfer(
    p_source_account_id uuid, p_destination_account_id uuid, p_amount numeric,
    p_date date, p_purpose text, p_operation_id uuid
) returns uuid language sql security invoker set search_path = '' set timezone = 'Asia/Manila' as $$
    select private.record_bank_transfer($1, $2, $3, $4, $5, $6);
$$;

-- The principal and optional fee are separate history entries, just like a withdrawal.
create table public."DepositDetails" (
    "TransactionID" uuid primary key references public."Transactions" ("TransactionID") on delete cascade,
    "UserID" uuid not null references auth.users (id) on delete cascade,
    "Method" text not null check ("Method" in ('Cash deposit machine', 'Over the counter', 'Cash-in agent')),
    "Location" text check (length("Location") between 1 and 120),
    "Fee" numeric(14,2) not null default 0 check ("Fee" >= 0),
    "FeeTransactionID" uuid unique references public."Transactions" ("TransactionID"),
    check (("Fee" > 0) = ("FeeTransactionID" is not null))
);

create index deposit_details_user_idx on public."DepositDetails" ("UserID");
alter table public."DepositDetails" enable row level security;
revoke all on public."DepositDetails" from public, anon, authenticated;
grant select on public."DepositDetails" to authenticated;
create policy "Read own deposits" on public."DepositDetails"
    for select to authenticated using ("UserID" = (select auth.uid()));

create function private.record_deposit(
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
    cash_id uuid;
begin
    if owner_id is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
    if p_operation_id is null then raise exception 'Request identifier is required.'; end if;
    if p_method is null or p_method not in ('Cash deposit machine', 'Over the counter', 'Cash-in agent') then
        raise exception 'Select a deposit method.';
    end if;
    if length(place) > 120 then raise exception 'Deposit location is too long.'; end if;
    if p_date is null or not isfinite(p_date) or p_date > (now() at time zone 'Asia/Manila')::date then
        raise exception 'Choose today or an earlier date.';
    end if;
    if p_amount is null or p_amount not between 0.01 and 999999999999.99 or p_amount <> round(p_amount, 2)
       or p_fee is null or p_fee not between 0 and 999999999999.99 or p_fee <> round(p_fee, 2) then
        raise exception 'Check the deposit amount and fee. Use at most two decimal places.';
    end if;

    -- A retry after a lost response returns the original receipt without moving cash again.
    perform pg_advisory_xact_lock(hashtextextended(owner_id::text || p_operation_id::text, 0));
    select t."TransactionID" into txn from public."Transactions" t
        join public."DepositDetails" d using ("TransactionID", "UserID")
        where t."UserID" = owner_id and t."OperationID" = p_operation_id
          and t."DestinationBankAccountID" = p_bank_account_id and t."Amount" = p_amount and t."Date" = p_date
          and d."Method" = p_method and d."Location" is not distinct from place and d."Fee" = p_fee;
    if found then return txn; end if;

    cash_id := private.cash_account_id();
    if p_bank_account_id is null or p_bank_account_id = cash_id then
        raise exception 'Deposit to a bank or e-wallet.';
    end if;

    -- Lock both sides in the same order as a withdrawal, including opposite-direction requests.
    perform "BankAccountID" from public."BankAccounts"
    where "UserID" = owner_id and "BankAccountID" in (p_bank_account_id, cash_id)
    order by "BankAccountID" for update;

    select "Name", coalesce(nullif(btrim("Vendor"), ''), "Name") into account_name, vendor
    from public."BankAccounts" where "BankAccountID" = p_bank_account_id and "UserID" = owner_id;
    if not found then raise exception 'Receiving account unavailable.'; end if;

    -- Untracked cash has no balance to debit. A registered Cash account covers the fee too.
    if cash_id is not null then
        update public."BankAccounts" set "Balance" = "Balance" - (p_amount + p_fee)
        where "BankAccountID" = cash_id and "UserID" = owner_id and "Balance" >= p_amount + p_fee;
        if not found then raise exception 'Insufficient cash for the deposit and fee.'; end if;
    end if;
    update public."BankAccounts" set "Balance" = "Balance" + p_amount
    where "BankAccountID" = p_bank_account_id and "UserID" = owner_id;

    insert into public."Transactions" (
        "UserID", "Date", "Sender", "Amount", "Reciever", "Transaction", "Category",
        "BankAccountID", "DestinationBankAccountID", "Type", "PaymentSource", "Purpose", "OperationID"
    ) values (
        owner_id, p_date, 'Cash', p_amount, account_name, 'Deposit to ' || account_name, 'Deposit',
        cash_id, p_bank_account_id, 'Transfer', 'Cash', concat_ws(' · ', p_method, place), p_operation_id
    ) returning "TransactionID" into txn;

    if p_fee > 0 then
        insert into public."Transactions" (
            "UserID", "Date", "Sender", "Amount", "Reciever", "Transaction", "Category",
            "ExpenseName", "BankAccountID", "Type", "PaymentSource", "OperationID"
        ) values (
            owner_id, p_date, 'Cash', p_fee, vendor, 'Deposit Fee · ' || vendor, 'Deposit Fee',
            vendor, cash_id, 'Expenses', 'Cash', gen_random_uuid()
        ) returning "TransactionID" into fee_txn;
    end if;
    insert into public."DepositDetails" ("TransactionID", "UserID", "Method", "Location", "Fee", "FeeTransactionID")
    values (txn, owner_id, p_method, place, p_fee, fee_txn);
    return txn;
end;
$$;

create function public.record_deposit(
    p_bank_account_id uuid, p_date date, p_method text, p_location text,
    p_amount numeric, p_fee numeric, p_operation_id uuid
) returns uuid language sql security invoker set search_path = '' as $$
    select private.record_deposit($1, $2, $3, $4, $5, $6, $7);
$$;

revoke all on function private.record_bank_transfer(uuid,uuid,numeric,date,text,uuid),
    public.record_bank_transfer(uuid,uuid,numeric,date,text,uuid),
    private.record_deposit(uuid,date,text,text,numeric,numeric,uuid),
    public.record_deposit(uuid,date,text,text,numeric,numeric,uuid) from public, anon, authenticated;
grant execute on function private.record_bank_transfer(uuid,uuid,numeric,date,text,uuid),
    public.record_bank_transfer(uuid,uuid,numeric,date,text,uuid),
    private.record_deposit(uuid,date,text,text,numeric,numeric,uuid),
    public.record_deposit(uuid,date,text,text,numeric,numeric,uuid) to authenticated;
