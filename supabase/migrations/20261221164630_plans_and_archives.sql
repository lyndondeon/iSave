-- Additive only. Existing loans retain their status and history.
set local lock_timeout = '4s';

alter table public."Loans" add column "ClosedDate" date, add column "ClosingReason" text;
alter table public."MonthlyBills"
    add column "Status" text not null default 'active' check ("Status" in ('active','closed')),
    add column "ClosedDate" date, add column "ClosingReason" text;

create table public."Goals" (
    "GoalID" uuid primary key default gen_random_uuid(),
    "UserID" uuid not null default auth.uid() references auth.users(id) on delete cascade,
    "Name" text not null check (length("Name") between 1 and 100 and "Name" ~ '[^[:space:]]'),
    "Category" text not null check (length(btrim("Category")) between 1 and 100),
    "StartDate" date not null check ("StartDate" between date '0100-01-01' and date '9999-12-31'),
    "Frequency" text not null check ("Frequency" in ('weekly','monthly','quarterly','semiannual','yearly')),
    "GoalType" text not null check ("GoalType" in ('amount','date','custom')),
    "TargetAmount" numeric(14,2) check ("TargetAmount" between 0.01 and 999999999999.99),
    "EndDate" date check ("EndDate" between "StartDate" and date '9999-12-31'),
    "AutoCalculate" boolean not null default false,
    "Status" text not null default 'active' check ("Status" in ('active','closed')),
    "ClosedDate" date,
    "ClosingReason" text,
    "DraftKey" text check (length("DraftKey") <= 100),
    created_at timestamptz not null default now(),
    unique ("UserID","DraftKey"),
    unique ("UserID","GoalID"),
    check (not "AutoCalculate" or ("TargetAmount" is not null and "EndDate" is not null)),
    check ("GoalType" = 'custom' or
           ("GoalType" = 'amount' and "TargetAmount" is not null and "EndDate" is null) or
           ("GoalType" = 'date' and "EndDate" is not null and "TargetAmount" is null))
);

create table public."GoalContributions" (
    "ContributionID" uuid primary key default gen_random_uuid(),
    "UserID" uuid not null default auth.uid(),
    "GoalID" uuid not null,
    "DueDate" date not null check (isfinite("DueDate")),
    "Amount" numeric(14,2) not null check ("Amount" between 0.01 and 999999999999.99),
    "SavedDate" date not null default (now() at time zone 'Asia/Manila')::date,
    unique ("UserID","GoalID","DueDate"),
    foreign key ("UserID","GoalID") references public."Goals" ("UserID","GoalID") on delete cascade
);

alter table public."Goals" enable row level security;
alter table public."GoalContributions" enable row level security;
revoke all on public."Goals", public."GoalContributions" from public, anon, authenticated;
grant select on public."Goals", public."GoalContributions" to authenticated;
grant insert ("Name","Category","StartDate","Frequency","GoalType","TargetAmount","EndDate","AutoCalculate","DraftKey")
    on public."Goals" to authenticated;
grant insert ("GoalID","DueDate","Amount") on public."GoalContributions" to authenticated;
create policy goals_read on public."Goals" for select to authenticated using ("UserID" = (select auth.uid()));
create policy goals_create on public."Goals" for insert to authenticated with check ("UserID" = (select auth.uid()));
create policy contributions_read on public."GoalContributions" for select to authenticated using ("UserID" = (select auth.uid()));
create policy contributions_create on public."GoalContributions" for insert to authenticated with check ("UserID" = (select auth.uid()));

-- Runs for both manual closures and the existing loan payment RPC's final update.
-- A single active -> closed transition creates exactly one zero-value history row.
create function private.record_item_closure() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    v_label text;
    v_category text;
    v_source text := 'No Cash Movement';
    v_loan uuid;
    v_complete boolean := false;
    v_today date := (now() at time zone 'Asia/Manila')::date;
begin
    if auth.uid() is null or new."UserID" is distinct from auth.uid() then
        raise exception 'Invalid owner' using errcode = '42501';
    end if;
    new."ClosedDate" := v_today;
    if tg_table_name = 'Loans' then
        v_loan := new."LoanID";
        select coalesce(sum(p."Amount"),0) + coalesce(new."PreviouslyPaid",0)
            >= coalesce(new."TotalPayable",new."OriginalAmount") into v_complete
        from public."LoanPayments" p where p."LoanID" = v_loan and p."UserID" = new."UserID";
        if v_complete then
            select coalesce(t."PaymentSource", b."Name") into v_source
            from public."LoanPayments" p
            left join public."Transactions" t on t."TransactionID" = p."TransactionID" and t."UserID" = p."UserID"
            left join public."BankAccounts" b on b."BankAccountID" = p."BankAccountID" and b."UserID" = p."UserID"
            where p."LoanID" = v_loan and p."UserID" = new."UserID"
            order by p.created_at desc, p."PaymentID" desc limit 1;
        end if;
        v_label := case when v_complete then 'Complete Loan' else 'Closed Uncomplete Loan' end;
        v_category := v_label;
    elsif tg_table_name = 'MonthlyBills' then
        v_label := 'Closed Bill';
        v_category := 'Bill Closing';
    elsif tg_table_name = 'Goals' then
        if new."EndDate" <= v_today and (new."EndDate" < v_today or new."TargetAmount" is null) then
            v_complete := true;
            new."ClosedDate" := new."EndDate";
        end if;
        if not v_complete and new."TargetAmount" is not null then
            select coalesce(sum("Amount"),0) >= new."TargetAmount" into v_complete
            from public."GoalContributions" where "UserID" = new."UserID" and "GoalID" = new."GoalID";
        end if;
        v_label := case when v_complete then 'Complete Goal' else 'Closed Uncomplete Goal' end;
        v_category := case when v_complete then 'Complete Goals' else v_label end;
    else
        raise exception 'Unsupported archive kind';
    end if;
    if v_complete then
        new."ClosingReason" := 'Complete';
    elsif new."ClosingReason" is null or new."ClosingReason" !~ '[^[:space:]]'
        or length(new."ClosingReason") > 500 then
        raise exception 'Enter a reason for closing (up to 500 characters).';
    end if;
    insert into public."Transactions" ("UserID","Date","Type","Transaction","Category","Amount",
            "PaymentSource","LoanID","Notes","created_at")
    values (new."UserID",new."ClosedDate",'Closure',v_label || ' · ' || new."Name",v_category,
            0,coalesce(v_source,'No Cash Movement'),v_loan,new."ClosingReason",clock_timestamp());
    return new;
end;
$$;
revoke all on function private.record_item_closure() from public, anon, authenticated;

create trigger record_item_closure before update of "Status" on public."Loans"
for each row when (old."Status" = 'active' and new."Status" = 'closed')
execute function private.record_item_closure();
create trigger record_item_closure before update of "Status" on public."MonthlyBills"
for each row when (old."Status" = 'active' and new."Status" = 'closed')
execute function private.record_item_closure();
create trigger record_item_closure before update of "Status" on public."Goals"
for each row when (old."Status" = 'active' and new."Status" = 'closed')
execute function private.record_item_closure();

-- Guard the existing bill payment RPC too. Any expense in the same transaction rolls back.
create function private.require_active_bill() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
    perform 1 from public."MonthlyBills" where "BillID" = new."BillID"
        and "UserID" = new."UserID" and "Status" = 'active' for update;
    if not found then raise exception 'Bill already closed.'; end if;
    return new;
end;
$$;
revoke all on function private.require_active_bill() from public, anon, authenticated;
create trigger require_active_bill before insert on public."MonthlyBillPayments"
for each row execute function private.require_active_bill();

-- Keep the last day open for its contribution. Reconcile expired plans on the next visit.
create function private.archive_item(p_kind text, p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
    v_user uuid := auth.uid();
begin
    if v_user is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
    if p_kind = 'bill' then
        update public."MonthlyBills" set "Status"='closed', "ClosingReason"=btrim(p_reason)
        where "UserID"=v_user and "BillID"=p_id and "Status"='active';
    elsif p_kind = 'loan' then
        update public."Loans" set "Status"='closed', "ClosingReason"=btrim(p_reason)
        where "UserID"=v_user and "LoanID"=p_id and "Status"='active';
    elsif p_kind = 'goal' then
        update public."Goals" set "Status"='closed', "ClosingReason"=btrim(p_reason)
        where "UserID"=v_user and "GoalID"=p_id and "Status"='active';
    elsif p_kind = 'expired_goals' then
        update public."Goals" set "Status"='closed'
        where "UserID"=v_user and "Status"='active' and "EndDate" < (now() at time zone 'Asia/Manila')::date;
        return;
    else
        raise exception 'Unknown item type.';
    end if;
    if not found then raise exception 'Item unavailable or already closed.'; end if;
end;
$$;
create function public.archive_item(p_kind text, p_id uuid, p_reason text) returns void
language sql security invoker set search_path = '' as $$
    select private.archive_item(p_kind, p_id, p_reason);
$$;
revoke all on function private.archive_item(text,uuid,text), public.archive_item(text,uuid,text) from public, anon;
grant execute on function private.archive_item(text,uuid,text), public.archive_item(text,uuid,text) to authenticated;

-- Contributions are savings records only. No bank, expense or payroll operation.
create function private.post_goal_contribution() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    g public."Goals"%rowtype;
    months integer;
    stride integer;
    saved numeric;
begin
    if auth.uid() is null or new."UserID" is distinct from auth.uid() then
        raise exception 'Invalid owner' using errcode = '42501';
    end if;
    select * into g from public."Goals" where "GoalID" = new."GoalID"
        and "UserID" = new."UserID" and "Status" = 'active' for update;
    if not found or new."DueDate" < g."StartDate" or new."DueDate" > g."EndDate"
        or g."EndDate" < new."SavedDate" then raise exception 'Goal is closed or date is outside the plan.'; end if;
    if g."Frequency" = 'weekly' then
        if (new."DueDate" - g."StartDate") % 7 <> 0 then raise exception 'Invalid weekly due date.'; end if;
    else
        months := (extract(year from new."DueDate") - extract(year from g."StartDate")) * 12
            + extract(month from new."DueDate") - extract(month from g."StartDate");
        stride := case g."Frequency" when 'monthly' then 1 when 'quarterly' then 3 when 'semiannual' then 6 else 12 end;
        if months % stride <> 0 or (g."StartDate" + make_interval(months => months))::date <> new."DueDate" then
            raise exception 'Invalid goal due date.';
        end if;
    end if;
    if g."TargetAmount" is not null then
        select sum("Amount") into saved from public."GoalContributions"
            where "UserID"=g."UserID" and "GoalID"=g."GoalID";
        if saved >= g."TargetAmount" then
            update public."Goals" set "Status"='closed' where "GoalID"=g."GoalID" and "UserID"=g."UserID";
        end if;
    end if;
    return new;
end;
$$;
revoke all on function private.post_goal_contribution() from public, anon, authenticated;
create trigger post_goal_contribution after insert on public."GoalContributions"
for each row execute function private.post_goal_contribution();
