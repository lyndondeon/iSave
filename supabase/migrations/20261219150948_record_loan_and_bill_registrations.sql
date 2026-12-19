-- A source insert and its history row commit together. No account or payment is changed.
set local lock_timeout = '4s';

create function private.record_registration_history()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
    if auth.uid() is null or new."UserID" is distinct from auth.uid() then
        raise exception 'Registration owner must match the signed-in user' using errcode = '42501';
    end if;

    if tg_relid = 'public."Loans"'::regclass then
        insert into public."Transactions" (
            "UserID", "Date", "created_at", "OperationID", "LoanID", "Type", "Category",
            "Transaction", "Amount", "PaymentSource"
        ) values (
            new."UserID", new."DateOfLoan", new."created_at", new."OperationID", new."LoanID",
            'Loan Registration', 'Add Loan', concat_ws(' · ', new."Name", new."Vendor", new."Category"),
            new."TotalPayable" - coalesce(new."PreviouslyPaid", 0), 'No cash movement'
        );
    elsif tg_relid = 'public."MonthlyBills"'::regclass then
        -- BillID is the stable registration key. Fixed bills must be positive, so zero
        -- unambiguously represents variable pricing in the non-null transaction amount.
        insert into public."Transactions" (
            "UserID", "Date", "created_at", "OperationID", "Type", "Category",
            "Transaction", "Amount", "PaymentSource"
        ) values (
            new."UserID", new."Date", new."created_at", new."BillID", 'Bill Registration',
            'Bill Registration', concat_ws(' · ', new."Name", new."Category"),
            coalesce(new."Amount", 0), 'No cash movement'
        );
    else
        raise exception 'Unsupported registration source';
    end if;
    return new;
end;
$$;

revoke all on function private.record_registration_history() from public, anon, authenticated;

create trigger record_existing_loan_registration
after insert on public."Loans"
for each row when (new."LoanSource" = 'existing')
execute function private.record_registration_history();

create trigger record_monthly_bill_registration
after insert on public."MonthlyBills"
for each row execute function private.record_registration_history();

-- Backfill only missing registrations. Keep the original timestamp and the balance
-- at registration, independent of payments that have occurred since then.
insert into public."Transactions" (
    "UserID", "Date", "created_at", "OperationID", "LoanID", "Type", "Category",
    "Transaction", "Amount", "PaymentSource"
)
select l."UserID", l."DateOfLoan", l."created_at", l."OperationID", l."LoanID",
       'Loan Registration', 'Add Loan', concat_ws(' · ', l."Name", l."Vendor", l."Category"),
       l."TotalPayable" - coalesce(l."PreviouslyPaid", 0), 'No cash movement'
from public."Loans" l
where l."LoanSource" = 'existing' and not exists (
    select 1 from public."Transactions" t
    where t."UserID" = l."UserID" and t."LoanID" = l."LoanID"
      and (t."Category" = 'Add Loan' or t."Type" = 'Loan Registration')
);

insert into public."Transactions" (
    "UserID", "Date", "created_at", "OperationID", "Type", "Category",
    "Transaction", "Amount", "PaymentSource"
)
select b."UserID", b."Date", b."created_at", b."BillID", 'Bill Registration',
       'Bill Registration', concat_ws(' · ', b."Name", b."Category"),
       coalesce(b."Amount", 0), 'No cash movement'
from public."MonthlyBills" b
where not exists (
    select 1 from public."Transactions" t
    where t."UserID" = b."UserID" and t."OperationID" = b."BillID" and t."Type" = 'Bill Registration'
);
