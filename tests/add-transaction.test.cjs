// Run with node --test tests/add-transaction.test.cjs. No database or browser required.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const app = vm.createContext({
    window: { supabase: { createClient: () => ({}) } },
    document: { addEventListener() {} }
});
for (const file of ["UniversalJS.js", "PlansAndGoals/GoalSchedule.js", "AddTransaction/TransactionData.js", "AddTransaction/AddTransactionJS.js"]) {
    vm.runInContext(read(file), app, { filename: file });
}

const today = "2026-12-29";

test("all app sidebars link to Add Transaction and the existing entry points remain available", () => {
    for (const page of ["Dashboard", "AddTransaction", "Transactions", "Loans", "MonthlyBills", "PlansAndGoals", "Calendar", "Banks"]) {
        const html = read(page + "/" + page + (page === "Calendar" ? ".HTML" : ".html"));
        const nav = html.match(/<nav class="sidebar-nav">([\s\S]*?)<\/nav>/)[1];
        const links = Array.from(nav.matchAll(/href="([^"]+)" class="nav-link( active)?"/g));
        assert.equal(links[1][1], "../AddTransaction/AddTransaction.html");
        assert.equal(links.filter(link => link[2]).length, 1);
        assert.equal(Boolean(links[1][2]), page === "AddTransaction");
        if (page === "Dashboard" || page === "Transactions") assert.match(html, /id="addTransactionBtn"/);
    }
});

test("seven shortcuts have distinct controls and no sample state is loaded", () => {
    const html = read("AddTransaction/AddTransaction.html");
    const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), match => match[1]);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(Array.from(html.matchAll(/data-action="([^"]+)"/g), match => match[1]),
        ["expenses", "transaction", "withdraw", "bills", "goals", "income", "payroll"]);
    assert.doesNotMatch(html, /TransactionPreview|preview=|Preview balance/);
    for (const file of ["AddTransaction/TransactionData.js", "AddTransaction/AddTransactionJS.js"]) {
        assert.doesNotMatch(read(file), /localStorage|sessionStorage|\.insert\(|\.update\(|\.upsert\(|\.delete\(/);
    }
});

test("opening Add Transaction reads only the signed-in user's accounts and schedules", async () => {
    const calls = [];
    const context = vm.createContext({
        window: { supabase: { createClient: () => ({}) } },
        document: { addEventListener() {} }
    });
    for (const file of ["UniversalJS.js", "PlansAndGoals/GoalSchedule.js", "AddTransaction/TransactionData.js"]) {
        vm.runInContext(read(file), context);
    }
    context.loadUserRows = async (id, table) => {
        assert.equal(id, "owner");
        calls.push(table);
        return [];
    };
    for (const type of ["bills", "loans", "goals"]) {
        assert.equal((await context.loadPaymentChoices("owner", type)).length, 0);
    }
    assert.equal((await context.loadTransactionAccounts("owner")).length, 0);
    assert.deepEqual(calls.sort(), ["BankAccounts", "GoalContributions", "Goals", "LoanPaymentSchedules",
        "LoanPayments", "Loans", "MonthlyBillPayments", "MonthlyBills"]);
});

test("money validation includes withdrawal fees and rejects invalid or repeated accounts", () => {
    assert.equal(app.transactionAmount("1,000.05"), 100005);
    for (const value of ["", "0.001", "-10", "2e3", "10,20", "1000000000000"]) {
        assert.equal(app.transactionAmount(value), null);
    }
    const accounts = [{ id: "a", balance: 1010 }];
    const entry = { type: "withdraw", accountId: "a", amount: 1000, fee: 10 };
    assert.equal(app.checkTransactionEntry(entry, accounts), null);
    assert.match(app.checkTransactionEntry({ ...entry, fee: 11 }, accounts), /insufficient/);
    assert.match(app.checkTransactionEntry({ ...entry, fee: null }, accounts), /fee/);
    assert.match(app.checkTransactionEntry({ ...entry, accountId: "missing" }, accounts), /registered/);
    assert.match(app.checkTransactionEntry({ ...entry, type: "transaction", receiverId: "a" }, accounts), /different/);
});

test("Cash is opt-in and stays distinct from a bank with the same nickname", () => {
    const toggle = read("Banks/Banks.html").match(/<input[^>]+id="bankCashToggle"[^>]*>/)[0];
    assert.match(toggle, /type="checkbox"/);
    assert.doesNotMatch(toggle, /checked/);
    assert.equal(app.isCashAccount({ Name: "Cash", Vendor: "Cash" }), true);
    assert.equal(app.isCashAccount({ Name: "Cash", Vendor: "RCBC" }), false);
    assert.equal(app.isCashAccount({ Name: "Cash" }), false);
});

test("Bank Transfer rejects cash on either side and still accepts two banks", () => {
    const accounts = [{ id: "wallet", cash: true, balance: 1000 }, { id: "a", balance: 1000 }, { id: "b", balance: 0 }];
    const transfer = (accountId, receiverId) => app.checkTransactionEntry({
        type: "transaction", amount: 100, accountId, receiverId
    }, accounts);
    assert.ok(transfer("wallet", "a"));
    assert.ok(transfer("a", "wallet"));
    assert.equal(transfer("a", "b"), null);
});

test("Withdraw is the default and Deposit checks cash plus fees instead of the receiving balance", () => {
    const toggle = read("AddTransaction/AddTransaction.html").match(/<input[^>]+id="depositToggle"[^>]*>/)[0];
    assert.doesNotMatch(toggle, /checked/);
    const bank = { id: "bank", balance: 0 };
    const accounts = [bank, { id: "cash", cash: true, balance: 1010 }];
    const deposit = { type: "deposit", accountId: "bank", amount: 1000, fee: 10, method: "Cash-in agent", date: today };
    assert.equal(app.checkTransactionEntry(deposit, accounts), null);
    assert.equal(app.checkTransactionEntry(deposit, [bank]), null);
    assert.match(app.checkTransactionEntry({ ...deposit, fee: 11 }, accounts), /Insufficient cash/);
    assert.match(app.checkTransactionEntry({ ...deposit, accountId: "cash" }, accounts), /bank or e-wallet/);
    assert.match(app.checkTransactionEntry({ ...deposit, type: "withdraw" }, accounts), /insufficient/);
    const [name, params] = app.transactionRequest(deposit, "retry");
    assert.equal(name, "record_deposit");
    assert.equal(params.p_bank_account_id, "bank");
    assert.equal(params.p_fee, 0.1);
    assert.equal(params.p_operation_id, "retry");
});

test("deposits show cash going to the bank without counting the principal as income", () => {
    const row = { Type: "Transfer", Category: "Deposit", Sender: "Cash", Reciever: "Payroll", Amount: 500 };
    assert.equal(app.getTransactionTitle(row), "Deposit to Payroll");
    assert.equal(app.getTransactionCategory(row), "Deposit");
    assert.equal(app.getTransactionPaymentSource(row, new Map()), "Cash → Payroll");
    assert.equal(app.formatTransactionAmount(row), "⇄ ₱500.00");
    const totals = app.getTransactionTotals([row, { Type: "Expenses", Category: "Deposit Fee", Amount: 5 }]);
    assert.equal(totals.income, 0);
    assert.equal(totals.net, -5);
});

test("tracked cash has one account ID for payments and cannot withdraw from itself", () => {
    const accounts = [{ id: "wallet", balance: 1000, cash: true }];
    const entry = { accountId: "wallet", cash: true, amount: 1000, date: today, item: { id: "item", due: today } };
    for (const type of ["expenses", "bills", "loans", "goals", "income", "payroll"]) {
        const [, params] = app.transactionRequest({ ...entry, type }, "request");
        assert.equal(params.p_bank_account_id, "wallet");
        if (type === "expenses" || type === "goals") assert.equal(params.p_payment_source, "Cash");
    }
    assert.match(app.checkTransactionEntry({ ...entry, type: "withdraw" }, accounts), /bank or e-wallet/);
    assert.match(app.checkTransactionEntry({ ...entry, type: "expenses", amount: 1001 }, accounts), /insufficient/);
    const [, untracked] = app.transactionRequest({ type: "expenses", accountId: null, amount: 10 }, "request");
    assert.equal(untracked.p_payment_source, "Cash");
    assert.equal(untracked.p_bank_account_id, null);
});

test("payment lists exclude completed, paid and closed items and retain exact centavos", () => {
    const bill = { BillID: "bill", Date: "2026-01-31", Amount: null, Status: "active" };
    const [due] = app.unpaidBills([bill], new Map(), "2026-02-01");
    assert.equal(due.due, "2026-02-28");
    assert.equal(due.amount, null);
    assert.equal(app.unpaidBills([bill, { ...bill, BillID: "closed", Status: "closed" }],
        new Map([["bill:2026-02-28", true]]), "2026-02-01").length, 0);
    const [loan] = app.unpaidLoans({
        loans: [{ LoanID: "loan", Status: "active", OriginalAmount: 100, PreviouslyPaid: 50 }],
        schedules: [
            { LoanID: "loan", AmountDue: 50, ScheduleID: 1, completedBeforeImport: true },
            { LoanID: "loan", AmountDue: 50, ScheduleID: 2, DueDate: today }
        ],
        payments: [{ LoanID: "loan", ScheduleID: 2, Amount: 49.99 }]
    });
    assert.equal(loan.balance, 1);
    assert.equal(loan.installments.length, 1);
    assert.equal(loan.installments[0].amount, 1);
    const goal = { start: "2026-12-01", frequency: "monthly", target: null,
        contributions: { "2026-12-01": { cents: 123 } } };
    const choices = app.pendingGoals([goal, { ...goal, closed: true }, { ...goal, end: "2026-12-20" }], today);
    assert.equal(choices.length, 1);
    assert.equal(choices[0].due, "2027-01-01");
    assert.equal(choices[0].saved, 123);
});

test("each save uses the correct RPC with a stable retry key or period and no client-supplied user", () => {
    const entry = { accountId: "bank", receiverId: "other", date: today, amount: 10010, fee: 25,
        method: "ATM", source: "Interest", cutoff: "1st", vendor: "Shop", category: "Food and Drinks",
        purpose: "Transfer", item: { id: "item", due: "2026-12-01" } };
    for (const [type, rpc] of Object.entries({
        expenses: "record_expense_transaction", transaction: "record_bank_transfer",
        withdraw: "record_withdrawal", income: "record_income", payroll: "record_payroll_transaction",
        bills: "record_monthly_bill_payment", goals: "record_goal_contribution", loans: "record_loan_payment"
    })) {
        const [name, params] = app.transactionRequest({ ...entry, type }, "request");
        assert.equal(name, rpc);
        assert.equal(params.p_amount, 100.1);
        assert.ok(!("p_user_id" in params));
        assert.ok(!Object.values(params).includes(undefined));
        if (type === "goals" || type === "bills") assert.equal(params.p_due_date, entry.item.due);
        else assert.equal(params.p_operation_id, "request");
        if (type === "withdraw") assert.equal(params.p_fee, 0.25);
        if (type === "loans") assert.equal(params.p_schedule_id, null);
    }
    const [, cash] = app.transactionRequest({ ...entry, type: "income", accountId: null, payer: "Client" }, "id");
    assert.equal(cash.p_received_from, "Client");
    assert.equal(cash.p_bank_account_id, null);
});

test("history shows the payer and payee, retains names and counts only the withdrawal fee as expense", () => {
    const withdrawal = { Type: "Transfer", Category: "Withdrawal", Sender: "Union Bank", Reciever: "Cash", Amount: 100 };
    const fee = { Type: "Expenses", Category: "Withdrawal Fee", ExpenseName: "Union Bank", Amount: 15 };
    const income = { Type: "Income", Transaction: "Freelance work · Client", Category: "Freelance work",
        Sender: "Client", Reciever: "Payroll", Amount: 200 };
    const payment = row => app.getTransactionPaymentSource(row, new Map());
    assert.equal(app.getTransactionTitle(withdrawal), "Withdraw from Union Bank");
    assert.equal(app.getTransactionCategory(withdrawal), "Withdrawal");
    assert.equal(payment(withdrawal), "Union Bank → Cash");
    assert.equal(payment(income), "Client → Payroll");
    assert.equal(payment({ Type: "Expenses", Sender: "Payroll", Reciever: "Home electricity",
        BillPayment: { DueDate: today }, Notes: "Vendor | Due " + today }), "Payroll → Vendor");
    assert.equal(app.getTransactionTitle({ Type: "Income", Date: today, Payroll: "1st" }), "December 2026 · 1st Payroll");
    assert.equal(app.getTransactionTitle({ Type: "Transfer", Reciever: "Payroll 2" }), "Transfer to Payroll 2");
    assert.equal(app.getTransactionTitle({ Type: "Expenses", Category: "Groceries & Shopping", ExpenseName: "SM" }),
        "Groceries & Shopping · SM");
    assert.equal(app.formatTransactionAmount(withdrawal), "⇄ ₱100.00");
    assert.equal(app.formatTransactionAmount(fee), "−₱15.00");
    assert.equal(app.formatTransactionAmount(income), "+₱200.00");
    const totals = app.getTransactionTotals([income, withdrawal, fee]);
    assert.equal(totals.net, 185);
    assert.equal(totals.expenses, 15);
});
