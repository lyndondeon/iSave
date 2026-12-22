// Run with node --test tests/*.test.cjs. No database credentials needed.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const app = vm.createContext({
    window: { supabase: { createClient: () => ({}) } },
    document: { addEventListener() {} }
});
for (const file of ["UniversalJS.js", "PlansAndGoals/GoalSchedule.js", "PaymentDialog.js", "PaymentHistory.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), app, { filename: file });
}

test("weekly dues include every matching weekday through the end date", () => {
    const plan = { start: "2026-11-30", end: "2026-12-21", frequency: "weekly", contributions: {} };
    const dues = app.goalDues(plan, "2026-12-01", "2026-12-31");
    assert.deepEqual(Array.from(dues, row => row.key), ["2026-12-07", "2026-12-14", "2026-12-21"]);
    assert.ok(dues.every(row => row.total === null));
});

test("short months and leap years never shift the original due day", () => {
    for (const [start, frequency, index, expected] of [
        ["2026-01-31", "monthly", 1, "2026-02-28"],
        ["2026-01-31", "monthly", 2, "2026-03-31"],
        ["2026-11-30", "quarterly", 1, "2027-02-28"],
        ["2026-08-31", "semiannual", 1, "2027-02-28"],
        ["2028-02-29", "yearly", 4, "2032-02-29"]
    ]) assert.equal(app.goalDueDate({ start, frequency }, index), expected);
});

test("a closed plan keeps only saved entries in Calendar", () => {
    const plan = { start: "2026-12-01", frequency: "weekly", closed: true,
        contributions: { "2026-12-08": { cents: 5000, date: "2026-12-10" } } };
    const rows = app.goalDues(plan, "2026-12-01", "2026-12-31");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].key, "2026-12-08");
    assert.equal(rows[0].paid, 5000);
    assert.equal(rows[0].paymentDate, "2026-12-10");
});

test("calendar receipts retain the saved payment source and leave older entries unclassified", () => {
    const plan = { start: "2027-01-08", frequency: "weekly", contributions: {
        "2027-01-08": { cents: 10000, date: "2027-01-08" },
        "2027-01-15": { cents: 10000, date: "2027-01-15", source: "Cash" },
        "2027-01-22": { cents: 230769, date: "2027-01-22", source: "Bank / E-Wallet", accountName: "GCash" }
    } };
    const rows = app.goalDues(plan, "2027-01-01", "2027-01-31");
    assert.equal(rows[0].paymentSource, undefined);
    assert.equal(rows[1].paymentSource, "Cash");
    assert.equal(rows[1].accountName, undefined);
    assert.equal(rows[2].accountName, "GCash");
    assert.equal(rows[2].paid, 230769);
    assert.equal(rows[3].paymentSource, undefined);
});

test("bank savings show a debit without inflating income or expenses", () => {
    const row = { Type: "Goal Contribution", Category: "Goal Contribution", Transaction: "Goal Contribution · Japan Trip",
        Sender: "GCash", PaymentSource: "Bank / E-Wallet", BankAccountID: "bank1", Amount: 2307.69 };
    assert.equal(app.getTransactionType(row), "savings");
    assert.equal(app.getTransactionTitle(row), row.Transaction);
    assert.equal(app.getTransactionCategory(row), row.Category);
    assert.equal(app.getTransactionPaymentSource(row, new Map()), "GCash");
    assert.match(app.formatTransactionAmount(row), /^−₱2,307\.69$/);
    const totals = app.getTransactionTotals([row]);
    assert.equal(totals.income, 0);
    assert.equal(totals.expenses, 0);
});

test("the first and last due dates count, including all centavos", () => {
    const plan = { start: "2026-12-25", end: "2027-12-25", frequency: "monthly", auto: true, target: 13000001 };
    assert.equal(app.goalDueCount(plan, plan.end), 13);
    const sum = Array.from({ length: 13 }, (_, i) => app.goalEstimateCents(plan, i)).reduce((a, b) => a + b);
    assert.equal(sum, plan.target);
});

test("both history tables use closure snapshots and exclude them from cash totals", () => {
    for (const [label, category] of [
        ["Complete Goal", "Complete Goals"],
        ["Closed Uncomplete Goal", "Closed Uncomplete Goal"],
        ["Closed Bill", "Bill Closing"],
        ["Complete Loan", "Complete Loan"],
        ["Closed Uncomplete Loan", "Closed Uncomplete Loan"]
    ]) {
        const payment = label === "Complete Loan" ? "GCash" : "No Cash Movement";
        const row = { Type: "Closure", Transaction: label + " · Test", Category: category, PaymentSource: payment,
            LoanID: label.includes("Loan") ? "loan" : null, Loan: { Name: "New name" }, Amount: 100 };
        assert.equal(app.getTransactionTitle(row), row.Transaction);
        assert.equal(app.getTransactionCategory(row), category);
        assert.equal(app.getTransactionPaymentSource(row, new Map()), payment);
        assert.equal(app.getTransactionTotals([row]).net, 0);
    }
});

test("a short contribution cannot replace the scheduled amount or mark a goal paid", () => {
    const goal = { start: "2026-12-15", end: "2027-01-15", frequency: "monthly", auto: true,
        target: 200000, contributions: { "2026-12-15": { cents: 30000 } } };
    const [due] = app.goalDues(goal, "2026-12-01", "2026-12-31");
    const item = app.scheduledPayment(due, "2026-12-21");
    assert.equal(item.total, 100000);
    assert.equal(item.remaining, 70000);
    assert.equal(item.status, "overdue");
    assert.equal(app.currentGoalDue(goal, "2026-12-21").key, due.key);
    goal.contributions[due.key].cents = 100000;
    assert.equal(app.currentGoalDue(goal, "2026-12-21").key, "2027-01-15");
    goal.contributions["2027-01-15"] = { cents: 100000 };
    assert.equal(app.currentGoalDue(goal, "2026-12-21"), null);
});

test("the card uses the same exact centavos as Calendar, including variable weekly plans", () => {
    const goal = { start: "2026-12-07", end: "2026-12-21", frequency: "weekly", auto: true,
        target: 10000, contributions: { "2026-12-07": { cents: 3333 } } };
    assert.equal(app.currentGoalDue(goal, goal.start).total, 3334);
    goal.auto = false;
    assert.equal(app.currentGoalDue(goal, goal.start).total, null);
    assert.equal(app.scheduledPayment(app.goalInstallment(goal, 0), goal.start).status, "paid");
    goal.closed = true;
    assert.equal(app.currentGoalDue(goal, goal.start), null);
});

test("loan history totals each installment separately and uses the selected month", () => {
    const loan = { LoanID: "a", Name: "Clinic", OriginalAmount: 200 };
    const schedules = [
        { ScheduleID: 1, DueDate: "2026-07-05", AmountDue: 100 },
        { ScheduleID: 2, DueDate: "2026-08-05", AmountDue: 100 }
    ];
    const payments = [ [1, 35], [1, 65], [2, 99.99] ].map(([ScheduleID, Amount]) =>
        ({ LoanID: "a", ScheduleID, Amount, PaymentDate: "2026-06-25", BankAccountID: "bank" }));
    const rows = app.paymentHistoryRows("loan", loan, schedules, payments, new Map(), new Map([["bank", "GCash"]]));
    assert.equal(rows[0].status, "Partial");
    assert.equal(rows[1].title, "Clinic · July 2026 installment");
    assert.equal(rows[1].month, "July 2026");
    assert.equal(rows[1].source, "GCash");
    assert.equal(rows[1].status, "Fully Paid");
    assert.equal(rows[2].status, "Fully Paid");
});

test("bill and goal history show the payment month and retain cash without a transaction", () => {
    const transactions = new Map([["b", { ExpenseName: "Power", Type: "Expenses", Sender: "GCash" }]]);
    const [bill] = app.paymentHistoryRows("bill", { Name: "Power", Amount: 100 }, [], [
        { Amount: 100, DueDate: "2027-01-15", PaymentDate: "2026-12-20", TransactionID: "b" }
    ], transactions, new Map());
    assert.equal(bill.title, "Power · January 2027");
    assert.equal(bill.month, "December 2026");
    assert.equal(bill.source, "GCash");
    assert.equal(bill.status, "Fully Paid");
    const goal = { name: "Japan", start: "2026-12-15", end: "2027-01-15", frequency: "monthly",
        auto: true, target: 20000 };
    const [entry] = app.paymentHistoryRows("goal", goal, [], [
        { Amount: 99.99, DueDate: "2027-01-15", SavedDate: "2026-12-20", PaymentSource: "Cash" }
    ], transactions, new Map());
    assert.equal(entry.title, "Goal Contribution · Japan");
    assert.equal(entry.month, "December 2026");
    assert.equal(entry.source, "Cash");
    assert.equal(entry.status, "Partial");
});
