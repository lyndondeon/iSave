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
for (const file of ["UniversalJS.js", "PlansAndGoals/GoalSchedule.js"]) {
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
