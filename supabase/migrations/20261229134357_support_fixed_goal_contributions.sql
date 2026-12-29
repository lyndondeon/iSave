-- iSave | Fixed contributions and optional date-based contributions
set local lock_timeout = '4s';

alter table public."Goals"
    add column "ContributionAmount" numeric(14,2)
        check ("ContributionAmount" between 0.01 and 999999999999.99),
    drop constraint "Goals_GoalType_check",
    drop constraint "Goals_check1",
    drop constraint "Goals_check2",
    add constraint "Goals_plan_check" check (
        ("GoalType" = 'fixed' and "TargetAmount" is null and "EndDate" is null
            and "ContributionAmount" is not null and not "AutoCalculate") or
        ("GoalType" = 'amount' and "TargetAmount" is not null and "EndDate" is null
            and "ContributionAmount" is null and not "AutoCalculate") or
        ("GoalType" = 'date' and "EndDate" is not null and "TargetAmount" is null
            and not "AutoCalculate") or
        -- Keep old variable custom plans valid, even when both limits are absent.
        ("GoalType" = 'custom' and ("ContributionAmount" is null or "TargetAmount" is null)
            and (not "AutoCalculate" or "TargetAmount" is not null))
    );

grant insert ("ContributionAmount") on public."Goals" to authenticated;

-- Reject mismatches in the same transaction as the debit and savings entry.
create or replace function private.post_goal_contribution() returns trigger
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
    if g."ContributionAmount" is not null and new."Amount" <> g."ContributionAmount" then
        raise exception 'The contribution must match the scheduled amount.';
    end if;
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
