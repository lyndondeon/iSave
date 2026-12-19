// Run with node --test tests/loans.test.cjs. No network or database is used.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const app = vm.createContext({
    window: { supabase: { createClient: () => ({}) } },
    document: { addEventListener() {} }
});
for (const file of ["UniversalJS.js", "Loans/LoansJS.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), app, { filename: file });
}

test("the net deposit and the repayment schedule use different amounts", () => {
    const fees = { processing: { value: 2.5, unit: "percent", mode: "upfront" } };
    const terms = app.calculateLoanTerms(12000, 1, 12, 3, fees);
    assert.equal(terms.net, 1170000);
    assert.equal(terms.interest, 144000);
    assert.equal(terms.total, 1344000);
    assert.equal(terms.monthly, 112000);
    assert.equal(terms.paid, 336000);
    assert.equal(terms.remaining, 1008000);
});

test("fixed and percentage fees apply once, with rounding per fee", () => {
    const fees = {
        insurance: { value: 12, unit: "peso", mode: "financed" },
        stamps: { value: 10, unit: "peso", mode: "upfront" },
        other: { value: 1.2, unit: "percent", mode: "financed" }
    };
    const terms = app.calculateLoanTerms(1000, 0, 3, 2, fees);
    assert.equal(terms.net, 99000);
    assert.equal(terms.total, 102400);
    assert.equal(terms.paid, 68267);
    assert.equal(terms.remaining, 34133);
    const halfCent = { other: { value: 0.5, unit: "percent", mode: "upfront" } };
    assert.equal(app.calculateLoanTerms(5, 0, 1, 0, halfCent).upfront, 3);
});

test("completed months settle exactly, including the last centavo", () => {
    for (const months of [1, 3, 7, 12, 36, 360]) {
        let previous = 0;
        for (let count = 1; count <= months; count++) {
            const terms = app.calculateLoanTerms(9876.54, 1.2345, months, count, {});
            assert.ok(Math.abs(terms.paid - previous - terms.monthly) <= 1);
            assert.equal(terms.paid + terms.remaining, terms.total);
            if (count === months) assert.equal(terms.remaining, 0);
            previous = terms.paid;
        }
    }
});

test("zero proceeds and installments smaller than one centavo are rejected", () => {
    const fees = { other: { value: 100, unit: "percent", mode: "upfront" } };
    assert.ok(app.calculateLoanTerms(200, 0, 3, 0, fees).error);
    assert.ok(app.calculateLoanTerms(0.01, 0, 3, 0, {}).error);
});

test("prior months and later payments count once, with legacy balances preserved", async () => {
    const rows = {
        Loans: [
            { LoanID: 1, OriginalAmount: 12000, TotalPayable: 13440, MonthsCompleted: 3, PreviouslyPaid: 3360 },
            { LoanID: 2, OriginalAmount: 500, TotalPayable: null, PreviouslyPaid: null }
        ],
        LoanPaymentSchedules: [
            { LoanID: 1, ScheduleID: 10, PeriodNumber: 3, AmountDue: 1120 },
            { LoanID: 1, ScheduleID: 11, PeriodNumber: 4, AmountDue: 1120 }
        ],
        LoanPayments: [
            { LoanID: 1, ScheduleID: 11, Amount: 20 },
            { LoanID: 2, Amount: 100 }
        ]
    };
    app.loadUserRows = async (userId, table) => rows[table];
    const { loans, schedules, payments } = await app.loadLoanData("test");
    assert.equal(app.scheduleRemainingCents(schedules[0], payments), 0);
    assert.equal(app.scheduleRemainingCents(schedules[1], payments), 110000);
    assert.equal(app.loanRemainingCents(loans[0], payments), 1006000);
    assert.equal(app.loanRemainingCents(loans[1], payments), 40000);
});

test("loan proceeds affect net cash flow only and old registrations are neutral", () => {
    const totals = app.getTransactionTotals([
        { Type: "Expenses", Category: "Add Loan", Amount: 12000 },
        { Transaction: "Add Loan: Legacy", Amount: 700 },
        { Type: "Loan Proceeds", Amount: 11700 },
        { Type: "Expenses", Category: "Pay Loan", Amount: 1120 },
        { Type: "Income", Amount: 1500 },
        { Type: "Transfer", Amount: 3000 }
    ]);
    assert.equal(totals.income, 1500);
    assert.equal(totals.expenses, 1120);
    assert.equal(totals.proceeds, 11700);
    assert.equal(totals.net, 12080);
});
