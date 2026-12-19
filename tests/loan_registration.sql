-- Run in a single transaction as the DB owner. Only the temporary account is credited or debited.
-- No Auth accounts or profiles are created. The session claims and every test write roll back.
begin;
set local lock_timeout = '3s';

do $test$
declare
    u uuid;
    bank uuid;
    loan uuid;
    imported uuid;
    loan_op uuid := gen_random_uuid();
    import_op uuid := gen_random_uuid();
    pay_op uuid := gen_random_uuid();
    payment uuid;
    installment record;
    test_date date := date '2024-01-31';
    fees jsonb := '{"processing":{"unit":"percent","mode":"upfront","value":2.5}}';
begin
    select id into strict u from auth.users limit 1;
    perform set_config('request.jwt.claim.sub', u::text, true);
    insert into public."BankAccounts" ("Name","Vendor","Balance","UserID")
    values ('iSave test ' || gen_random_uuid(), 'Test', 5000, u) returning "BankAccountID" into bank;

    execute 'set local role authenticated';
    loan := public.create_loan_with_schedule('New', 12000, 1, 'Test', 'Personal Loan',
        test_date, 12, true, loan_op, 'new', bank, 0, fees);
    if loan is distinct from public.create_loan_with_schedule('New', 12000, 1, 'Test', 'Personal Loan',
        test_date, 12, true, loan_op, 'new', bank, 0, fees) then raise exception 'Duplicate registration'; end if;
    if not exists (select from public."Loans" where "LoanID" = loan and "TotalPayable" = 13440
        and "MonthlyAmount" = 1120 and "TotalFees" = 300 and "NetProceeds" = 11700) then
        raise exception 'New loan math';
    end if;
    if not exists (select from public."Transactions" where "LoanID" = loan and "Type" = 'Loan Proceeds'
        and "BankAccountID" = bank and "Amount" = 11700) then raise exception 'Proceeds history'; end if;
    if (select count(*) from public."LoanPaymentSchedules" where "LoanID" = loan) <> 12
        or not exists (select from public."LoanPaymentSchedules" where "LoanID" = loan
            and "DueDate" = '2024-02-29' and "PeriodNumber" = 1)
        or not exists (select from public."LoanPaymentSchedules" where "LoanID" = loan
            and "DueDate" = '2024-03-31' and "PeriodNumber" = 2) then raise exception 'Schedule dates'; end if;

    imported := public.create_loan_with_schedule('Imported', 12000, 1, 'Test', 'Personal Loan',
        test_date, 12, true, import_op, 'existing', bank, 3, fees);
    if imported is distinct from public.create_loan_with_schedule('Imported', 12000, 1, 'Test', 'Personal Loan',
        test_date, 12, true, import_op, 'existing', bank, 3, fees) then raise exception 'Duplicate import'; end if;
    if not exists (select from public."Loans" where "LoanID" = imported and "PreviouslyPaid" = 3360
        and "TotalPayable" - "PreviouslyPaid" = 10080)
        or exists (select from public."Transactions" where "LoanID" = imported)
        or exists (select from public."LoanPayments" where "LoanID" = imported)
        or (select "Balance" from public."BankAccounts" where "BankAccountID" = bank) is distinct from 16700
        then raise exception 'Imported history or balance'; end if;

    select * into strict installment from public."LoanPaymentSchedules"
        where "LoanID" = imported and "PeriodNumber" = 1;
    begin
        perform public.record_loan_payment(imported, installment."ScheduleID", bank, 1, current_date, gen_random_uuid());
        raise exception 'Allowed completed month';
    exception when raise_exception then
        if sqlerrm <> 'This installment was paid before registration' then raise; end if;
    end;
    for installment in select * from public."LoanPaymentSchedules" where "LoanID" = imported
        and "PeriodNumber" > 3 order by "PeriodNumber" loop
        if installment."PeriodNumber" = 4 then
            payment := public.record_loan_payment(imported, installment."ScheduleID", bank, 20, current_date, pay_op);
            if payment is distinct from public.record_loan_payment(imported, installment."ScheduleID", bank, 20,
                current_date, pay_op) then raise exception 'Payment retry'; end if;
            installment."AmountDue" := installment."AmountDue" - 20;
        end if;
        perform public.record_loan_payment(imported, installment."ScheduleID", bank, installment."AmountDue",
            current_date, gen_random_uuid());
    end loop;
    if (select "Status" from public."Loans" where "LoanID" = imported) is distinct from 'closed'
        or (select sum("Amount") from public."Transactions" where "LoanID" = imported and "Type" = 'Expenses')
            is distinct from 10080
        or (select "Balance" from public."BankAccounts" where "BankAccountID" = bank) is distinct from 6620
        then raise exception 'Loan closure or fees'; end if;

    imported := public.create_loan_with_schedule('Mixed', 1000, 0, 'Test', 'Personal Loan',
        test_date, 3, true, gen_random_uuid(), 'existing', null, 2,
        '{"insurance":{"unit":"peso","mode":"financed","value":12},
          "stamps":{"unit":"peso","mode":"upfront","value":10},
          "other":{"unit":"percent","mode":"financed","value":1.2}}');
    if not exists (select from public."Loans" where "LoanID" = imported and "TotalPayable" = 1024
        and "NetProceeds" = 990 and "TotalFees" = 34 and "PreviouslyPaid" = 682.67)
        or (select sum("AmountDue") from public."LoanPaymentSchedules" where "LoanID" = imported)
            is distinct from 1024 then raise exception 'Mixed fees or centavos'; end if;
    imported := public.create_loan_with_schedule('Paid', 100, 0, 'Test', 'Personal Loan',
        test_date, 3, true, gen_random_uuid(), 'existing', null, 3, '{}');
    if not exists (select from public."Loans" where "LoanID" = imported and "Status" = 'closed'
        and "PreviouslyPaid" = 100) then raise exception 'Fully paid import'; end if;
    imported := public.create_loan_with_schedule('Flexible', 100, 0, 'Test', 'Personal Loan',
        test_date, 3, false, gen_random_uuid(), 'existing', null, 1, '{}');
    if exists (select from public."LoanPaymentSchedules" where "LoanID" = imported) then
        raise exception 'Unwanted schedule';
    end if;
    begin
        perform public.record_loan_payment(imported, null, bank, 66.68, current_date, gen_random_uuid());
        raise exception 'Allowed excess payment';
    exception when raise_exception then
        if sqlerrm <> 'Payment exceeds the remaining loan balance' then raise; end if;
    end;
    perform public.record_loan_payment(imported, null, bank, 66.67, current_date, gen_random_uuid());
    if not exists (select from public."Loans" where "LoanID" = imported and "Status" = 'closed') then
        raise exception 'Flexible closure';
    end if;
    begin
        perform public.create_loan_with_schedule('Invalid', 100, 0, 'Test', 'Personal Loan',
            test_date, 12, true, gen_random_uuid(), 'new', bank, 0,
            '{"other":{"unit":"peso","mode":"upfront","value":100}}');
        raise exception 'Allowed zero proceeds';
    exception when raise_exception then
        if sqlerrm <> 'Upfront fees must be less than the loan amount' then raise; end if;
    end;
    begin
        perform public.create_loan_with_schedule('Invalid', 100, 0, 'Test', 'Personal Loan',
            test_date, 12, true, gen_random_uuid(), 'existing', null, 13, '{}');
        raise exception 'Allowed extra months';
    exception when raise_exception then
        if sqlerrm <> 'Invalid completed months' then raise; end if;
    end;
    perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
    begin
        perform public.create_loan_with_schedule('Invalid', 100, 0, 'Test', 'Personal Loan',
            test_date, 12, true, gen_random_uuid(), 'new', bank, 0, '{}');
        raise exception 'Allowed wrong owner';
    exception when raise_exception then
        if sqlerrm <> 'Receiving account not found' then raise; end if;
    end;
    reset role;
end;
$test$;
select 'Loan tests passed' result;
rollback;
