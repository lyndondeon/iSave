// iSave | Add Transaction. All calculations use centavos until the RPC boundary.
function transactionAmount(value) {
    const text = value.trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) return null;
    const cents = toCents(text.replaceAll(",", ""));
    return cents <= 99999999999999 ? cents : null;
}

function unpaidBills(bills, payments, today) {
    const month = new Date(today + "T00:00:00");
    const items = [];
    for (const bill of bills) {
        if (bill.Status !== "active") continue;
        const date = monthlyBillDueDate(bill.Date, month);
        const due = date ? localDateKey(date) : bill.Date;
        if (payments.has(bill.BillID + ":" + due)) continue;
        items.push({
            id: bill.BillID, name: bill.Name, category: bill.Category, vendor: bill.Vendor,
            due, amount: bill.Amount === null ? null : toCents(bill.Amount)
        });
    }
    return items;
}

function unpaidLoans({ loans, schedules, payments }) {
    const items = [];
    for (const loan of loans) {
        if (loan.Status !== "active") continue;
        const balance = loanRemainingCents(loan, payments);
        if (!balance) continue;
        const periods = schedules.filter(row => row.LoanID === loan.LoanID);
        const monthly = loan.MonthlyRequired ?? periods.length > 0;
        const installments = monthly ? periods.map(row => ({
            id: row.ScheduleID, due: row.DueDate,
            amount: Math.min(balance, scheduleRemainingCents(row, payments))
        })).filter(row => row.amount > 0).sort((a, b) => a.due.localeCompare(b.due)) : [];
        if (monthly && !installments.length) continue;
        items.push({
            id: loan.LoanID, name: loan.Name, vendor: loan.Vendor, category: loan.Category,
            balance, monthly: toCents(loan.MonthlyAmount), installments
        });
    }
    return items;
}

function pendingGoals(goals, today) {
    const items = [];
    for (const goal of goals) {
        if (goal.closed || (goal.end && goal.end < today)) continue;
        const saved = Object.values(goal.contributions).reduce((sum, entry) => sum + entry.cents, 0);
        if (goal.target !== null && saved >= goal.target) continue;
        const next = currentGoalDue(goal, today);
        if (!next || next.paid || next.total === 0) continue;
        items.push({
            id: goal.id, name: goal.name, category: goal.category,
            due: next.key, amount: next.total, saved, target: goal.target
        });
    }
    return items;
}

// Refresh the selected list on open. These reads must never create or close a record.
async function loadPaymentChoices(userId, type) {
    if (type === "loans") return unpaidLoans(await loadLoanData(userId));
    if (type === "goals") return pendingGoals(await readGoalSchedules(userId), getTodayDate());
    const [bills, payments] = await Promise.all([loadMonthlyBills(userId), loadMonthlyBillPayments(userId)]);
    return unpaidBills(bills, payments, getTodayDate());
}

async function loadTransactionAccounts(userId) {
    const rows = await loadUserRows(userId, "BankAccounts", "BankAccountID,Name,Vendor,Balance", "BankAccountID");
    return rows.map(row => ({
        id: row.BankAccountID, name: row.Name, balance: toCents(row.Balance), cash: isCashAccount(row)
    })).sort((a, b) => a.name.localeCompare(b.name));
}

function checkTransactionEntry(entry, accounts) {
    const { type, accountId, amount, fee = 0, item } = entry;
    if (!Number.isSafeInteger(amount) || amount <= 0) return "Enter a positive amount.";
    if (!Number.isSafeInteger(fee) || fee < 0) {
        return type === "deposit" ? "Enter a valid deposit fee." : "Enter a valid withdrawal fee.";
    }
    if (type === "transaction" && (accountId === entry.receiverId ||
        !accounts.some(account => account.id === entry.receiverId && !account.cash))) {
        return "Choose two different banks or e-wallets. Use Withdraw/Deposit for cash.";
    }
    if (accountId || ["transaction", "withdraw", "deposit", "loans", "payroll"].includes(type)) {
        const selected = accounts.find(account => account.id === accountId);
        if (!selected) return "Choose a registered account.";
        if (selected.cash && ["transaction", "withdraw", "deposit"].includes(type)) {
            return "Choose a bank or e-wallet.";
        }
        if (type === "deposit") {
            const cash = accounts.find(account => account.cash);
            if (cash && amount + fee > cash.balance) return "Insufficient cash for the deposit and fee.";
        } else if (type !== "income" && type !== "payroll" && amount + fee > selected.balance) {
            return "The selected account has insufficient funds.";
        }
    }
    if (type === "loans" && amount > (entry.installment?.amount ?? item.balance)) {
        return "The payment exceeds the remaining balance for this selection.";
    }
    if (type === "goals" && item.target !== null && amount > item.target - item.saved) {
        return "The contribution exceeds the remaining target.";
    }
    return null;
}

// A submit is one call. Never update balances directly from the browser.
function transactionRequest(entry, operationId) {
    const { type, accountId, amount, date, item } = entry;
    const payment = { p_bank_account_id: accountId, p_amount: amount / 100 };
    const source = !accountId || entry.cash ? "Cash" : "Bank / E-Wallet";
    const request = { ...payment, p_date: date, p_operation_id: operationId };
    switch (type) {
        case "expenses":
            return ["record_expense_transaction", {
                ...request, p_category: entry.category, p_expense_name: entry.vendor,
                p_payment_source: source, p_notes: entry.notes || null
            }];
        case "transaction":
            return ["record_bank_transfer", {
                p_source_account_id: accountId, p_destination_account_id: entry.receiverId,
                p_amount: payment.p_amount, p_date: date, p_purpose: entry.purpose, p_operation_id: operationId
            }];
        case "payroll":
            return ["record_payroll_transaction", { ...request, p_payroll: entry.cutoff }];
        case "income":
            return ["record_income", {
                ...request, p_source: entry.source, p_received_from: entry.payer || null, p_notes: entry.notes || null
            }];
        case "withdraw":
        case "deposit":
            return [type === "deposit" ? "record_deposit" : "record_withdrawal", {
                ...request, p_method: entry.method, p_location: entry.location || null, p_fee: entry.fee / 100
            }];
        case "loans":
            return ["record_loan_payment", {
                ...payment, p_payment_date: date, p_loan_id: item.id, p_schedule_id: entry.installment?.id ?? null,
                p_operation_id: operationId
            }];
        case "bills":
            return ["record_monthly_bill_payment", {
                ...payment, p_payment_date: date, p_bill_id: item.id, p_due_date: item.due
            }];
        case "goals":
            return ["record_goal_contribution", {
                ...payment, p_goal_id: item.id, p_due_date: item.due, p_payment_source: source
            }];
        default:
            throw new Error("Choose a transaction type.");
    }
}
