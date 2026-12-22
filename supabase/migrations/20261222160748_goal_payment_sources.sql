-- Existing contributions predate payment sources. They remain unclassified.
set local lock_timeout = '4s';

alter table public."GoalContributions"
    add column "PaymentSource" text,
    add column "BankAccountID" uuid references public."BankAccounts"("BankAccountID"),
    add column "AccountName" text,
    add column "TransactionID" uuid unique references public."Transactions"("TransactionID"),
    add constraint goal_source_check check (
        (("PaymentSource" is null or "PaymentSource" = 'Cash') and "BankAccountID" is null
            and "AccountName" is null and "TransactionID" is null)
        or ("PaymentSource" is not null and "PaymentSource" = 'Bank / E-Wallet'
            and "BankAccountID" is not null and "AccountName" is not null and "TransactionID" is not null)
    );
create index goal_contribution_bank_idx on public."GoalContributions" ("BankAccountID");

-- Clients can still read their own contributions. All new writes use the atomic RPC.
revoke insert ("GoalID","DueDate","Amount") on public."GoalContributions" from authenticated;

create function private.record_goal_contribution(
    p_goal_id uuid, p_due_date date, p_amount numeric, p_payment_source text, p_bank_account_id uuid
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
    owner_id uuid := auth.uid();
    goal public."Goals"%rowtype;
    previous public."GoalContributions"%rowtype;
    account_name text;
    txn_id uuid;
    contribution_id uuid;
    saved_on date := (now() at time zone 'Asia/Manila')::date;
begin
    if owner_id is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
    if p_amount is null or p_amount not between 0.01 and 999999999999.99 or p_amount <> round(p_amount,2) then
        raise exception 'Enter a positive amount with up to two decimal places.';
    end if;
    if p_due_date is null or not isfinite(p_due_date) then raise exception 'Invalid due date.'; end if;
    if p_payment_source is null or p_payment_source not in ('Cash','Bank / E-Wallet')
       or (p_payment_source = 'Cash') <> (p_bank_account_id is null) then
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

    if p_payment_source = 'Bank / E-Wallet' then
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

create function public.record_goal_contribution(
    p_goal_id uuid, p_due_date date, p_amount numeric, p_payment_source text, p_bank_account_id uuid
) returns uuid
language sql security invoker set search_path = ''
as $$
    select private.record_goal_contribution(p_goal_id, p_due_date, p_amount, p_payment_source, p_bank_account_id);
$$;
revoke all on function private.record_goal_contribution(uuid,date,numeric,text,uuid),
    public.record_goal_contribution(uuid,date,numeric,text,uuid) from public, anon;
grant execute on function private.record_goal_contribution(uuid,date,numeric,text,uuid),
    public.record_goal_contribution(uuid,date,numeric,text,uuid) to authenticated;
