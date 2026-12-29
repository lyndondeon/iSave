-- Optional cash on hand. No new accounts, balance changes or historical reclassification on migration.
set local lock_timeout = '3s';

-- Both fields are set by the Cash toggle. A bank previously nicknamed Cash stays a bank.
-- The existing unique index on user and normalized name permits only one per owner.
create function private.cash_account_id() returns uuid
language sql stable security invoker set search_path = '' as $$
    select "BankAccountID" from public."BankAccounts"
    where "UserID" = (select auth.uid()) and "Name" = 'Cash' and "Vendor" = 'Cash';
$$;
revoke all on function private.cash_account_id() from public, anon, authenticated;

create or replace function private.record_expense_transaction(
    p_amount numeric, p_date date, p_category text, p_expense_name text, p_payment_source text,
    p_bank_account_id uuid, p_notes text, p_operation_id uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
    v_user_id uuid := auth.uid();
    cash_id uuid;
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

    -- Monthly bills also use this function. Older clients send null for cash.
    cash_id := private.cash_account_id();
    if p_payment_source = 'Cash' then
        if p_bank_account_id is not null and p_bank_account_id is distinct from cash_id then
            raise exception 'Choose the registered Cash account.';
        end if;
        p_bank_account_id := cash_id;
    elsif p_payment_source = 'Bank / E-Wallet' then
        if p_bank_account_id is null then raise exception 'Select a registered bank or e-wallet'; end if;
        if p_bank_account_id = cash_id then p_payment_source := 'Cash'; end if;
    else
        raise exception 'Choose Cash or a registered Bank / E-Wallet';
    end if;

    v_sender := 'Cash';
    if p_bank_account_id is not null then
        update public."BankAccounts" set "Balance" = "Balance" - p_amount
        where "BankAccountID" = p_bank_account_id and "UserID" = v_user_id and "Balance" >= p_amount
        returning "Name" into v_sender;
        if not found then raise exception 'Account unavailable or insufficient balance.'; end if;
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

create or replace function private.record_income(
    p_source text, p_received_from text, p_amount numeric, p_date date,
    p_bank_account_id uuid, p_notes text, p_operation_id uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
    owner_id uuid := auth.uid();
    payer text := nullif(btrim(p_received_from), '');
    note text := nullif(btrim(p_notes), '');
    destination text := 'Cash';
    txn uuid;
    cash_id uuid;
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
    cash_id := private.cash_account_id();
    select t."TransactionID" into txn from public."Transactions" t
        join public."IncomeDetails" i using ("TransactionID", "UserID")
        where t."UserID" = owner_id and t."OperationID" = p_operation_id
          and (t."BankAccountID" is not distinct from p_bank_account_id
               or (p_bank_account_id is null and t."BankAccountID" = cash_id))
          and t."Amount" = p_amount
          and t."Date" = p_date and t."Notes" is not distinct from note
          and i."Source" = p_source and i."ReceivedFrom" is not distinct from payer;
    if found then return txn; end if;

    p_bank_account_id := coalesce(p_bank_account_id, cash_id);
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
        case when p_bank_account_id is not distinct from cash_id then 'Cash' else 'Bank / E-Wallet' end, note, p_operation_id
    ) returning "TransactionID" into txn;
    insert into public."IncomeDetails" ("TransactionID", "UserID", "Source", "ReceivedFrom")
    values (txn, owner_id, p_source, payer);
    return txn;
end;
$$;

create or replace function private.record_withdrawal(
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

    cash_id := private.cash_account_id();
    if p_bank_account_id = cash_id then raise exception 'Withdraw from a bank or e-wallet.'; end if;
    if cash_id is not null then
        -- Match the lock order used by transfers between these same accounts.
        perform "BankAccountID" from public."BankAccounts"
        where "UserID" = owner_id and "BankAccountID" in (p_bank_account_id, cash_id)
        order by "BankAccountID" for update;
    end if;

    update public."BankAccounts" set "Balance" = "Balance" - (p_amount + p_fee)
    where "BankAccountID" = p_bank_account_id and "UserID" = owner_id and "Balance" >= p_amount + p_fee
    returning "Name", coalesce(nullif(btrim("Vendor"), ''), "Name") into account_name, vendor;
    if not found then raise exception 'Account unavailable or insufficient balance including fees.'; end if;

    if cash_id is not null then
        update public."BankAccounts" set "Balance" = "Balance" + p_amount
        where "BankAccountID" = cash_id and "UserID" = owner_id;
        if not found then raise exception 'Cash account unavailable.'; end if;
    end if;

    insert into public."Transactions" (
        "UserID", "Date", "Sender", "Amount", "Reciever", "Transaction", "Category",
        "BankAccountID", "DestinationBankAccountID", "Type", "PaymentSource", "Purpose", "OperationID"
    ) values (
        owner_id, p_date, account_name, p_amount, 'Cash', 'Withdraw from ' || account_name, 'Withdrawal',
        p_bank_account_id, cash_id, 'Transfer', account_name, concat_ws(' · ', p_method, place), p_operation_id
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

create or replace function private.record_goal_contribution(
    p_goal_id uuid, p_due_date date, p_amount numeric, p_payment_source text, p_bank_account_id uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
    owner_id uuid := auth.uid();
    goal public."Goals"%rowtype;
    previous public."GoalContributions"%rowtype;
    account_name text;
    txn_id uuid;
    cash_id uuid;
    contribution_id uuid;
    saved_on date := (now() at time zone 'Asia/Manila')::date;
begin
    if owner_id is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
    if p_amount is null or p_amount not between 0.01 and 999999999999.99 or p_amount <> round(p_amount,2) then
        raise exception 'Enter a positive amount with up to two decimal places.';
    end if;
    if p_due_date is null or not isfinite(p_due_date) then raise exception 'Invalid due date.'; end if;
    cash_id := private.cash_account_id();
    if p_payment_source = 'Cash' then
        if p_bank_account_id is not null and p_bank_account_id is distinct from cash_id then
            raise exception 'Choose the registered Cash account.';
        end if;
        p_bank_account_id := cash_id;
    elsif p_payment_source = 'Bank / E-Wallet' and p_bank_account_id is not null then
        if p_bank_account_id = cash_id then p_payment_source := 'Cash'; end if;
    else
        raise exception 'Select Cash or a registered bank or e-wallet.';
    end if;

    -- Lock the plan first. A retry for the same due date must never charge twice.
    select * into goal from public."Goals"
    where "GoalID" = p_goal_id and "UserID" = owner_id for update;
    if not found then raise exception 'Goal unavailable.'; end if;
    select * into previous from public."GoalContributions"
    where "UserID" = owner_id and "GoalID" = p_goal_id and "DueDate" = p_due_date;
    if found then
        if previous."Amount" = p_amount and previous."PaymentSource" = p_payment_source
           and previous."BankAccountID" is not distinct from p_bank_account_id then
            return previous."ContributionID";
        end if;
        raise exception 'Already saved for this date.' using errcode = '23505';
    end if;
    if goal."Status" <> 'active' then raise exception 'Goal already closed.'; end if;

    if p_bank_account_id is not null then
        update public."BankAccounts" set "Balance" = "Balance" - p_amount
        where "UserID" = owner_id and "BankAccountID" = p_bank_account_id and "Balance" >= p_amount
        returning "Name" into account_name;
        if not found then raise exception 'Account unavailable or insufficient balance.'; end if;

        insert into public."Transactions" (
            "UserID", "Date", "Sender", "Reciever", "Amount", "Transaction", "Category",
            "Type", "PaymentSource", "BankAccountID", "Notes", "OperationID"
        ) values (
            owner_id, saved_on, account_name, goal."Name", p_amount, 'Goal Contribution · ' || goal."Name",
            'Goal Contribution', 'Goal Contribution', p_payment_source, p_bank_account_id,
            'Due ' || p_due_date::text, gen_random_uuid()
        ) returning "TransactionID" into txn_id;
    end if;

    -- The existing schedule/completion trigger runs here. Its errors roll back the debit and history.
    insert into public."GoalContributions" (
        "UserID", "GoalID", "DueDate", "Amount", "SavedDate",
        "PaymentSource", "BankAccountID", "AccountName", "TransactionID"
    ) values (
        owner_id, p_goal_id, p_due_date, p_amount, saved_on,
        p_payment_source, p_bank_account_id, account_name, txn_id
    ) returning "ContributionID" into contribution_id;
    return contribution_id;
end;
$$;

-- Preserve the untracked and historical cases. Allow a Cash payment with a linked receipt.
alter table public."GoalContributions"
    drop constraint goal_source_check,
    add constraint goal_source_check check (
        (("PaymentSource" is null or "PaymentSource" = 'Cash') and "BankAccountID" is null
            and "AccountName" is null and "TransactionID" is null)
        or ("PaymentSource" is not null and "BankAccountID" is not null
            and "AccountName" is not null and "TransactionID" is not null
            and ("PaymentSource" = 'Bank / E-Wallet' or ("PaymentSource" = 'Cash' and "AccountName" = 'Cash')))
    );
