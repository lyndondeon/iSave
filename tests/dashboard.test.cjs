const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const app = vm.createContext({
    window: { supabase: { createClient: () => ({}) } },
    document: { addEventListener() {} }
});
for (const script of ["UniversalJS.js", "TransactionCharts.js", "Transactions/TransactionsJS.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", script), "utf8"), app);
}

const today = "2026-01-19";

test("registration snapshots retain the original labels without changing cash flow", () => {
    const loan = { Type: "Loan Registration", Transaction: "Test 5 · GLoan · Personal Loan",
        Loan: { Name: "Renamed" }, Category: "Add Loan", Amount: 20000 };
    const fixed = { Type: "Bill Registration", Transaction: "Kuryente · Electricity Bill", Amount: "5000.00" };
    const variable = { Type: "Bill Registration", Transaction: "Tubig · Water Bill", Amount: "0.00" };
    const rows = [loan, fixed, variable];
    for (const row of rows) {
        assert.equal(app.getTransactionType(row), "registration");
        assert.equal(app.getTransactionTitle(row), row.Transaction);
        assert.equal(app.getTransactionPaymentSource(row, new Map()), "No cash movement");
    }
    assert.equal(app.getTransactionCategory(loan), "Existing Loan");
    assert.equal(app.getTransactionCategory(fixed), "Bill Registration");
    assert.equal(app.formatTransactionAmount(loan), "₱20,000.00");
    assert.equal(app.formatTransactionAmount(fixed), "₱5,000.00/month");
    assert.equal(app.formatTransactionAmount(variable), "Variable");
    assert.deepEqual({ ...app.getTransactionTotals(rows) },
        { income: 0, expenses: 0, proceeds: 0, net: 0, savingsRate: null });
});

const transactions = [
    { Date: "2025-12-31", created_at: today, Type: "Income", Amount: 1000 },
    { Date: "2026-01-20", Type: "Expenses", Amount: 2000 },
    { Date: today, Type: "Transfer", Amount: 9000 },
    { Date: today, Type: "Loan Proceeds", Amount: 5000 },
    { Date: today, Type: "Expenses", Category: "Pay Loan", Amount: 3000 },
    { Date: "2026-01-05", Type: "Expenses", BillPayment: { DueDate: "2025-12-31" }, Amount: 5000 },
    { Date: "2026-01-02", Type: "Expenses", Amount: "10000.00" },
    { Date: "2026-01-01", Type: "Income", Amount: "30000.00" }
];

test("month-to-date totals include the first day and today, using payment dates", () => {
    assert.deepEqual({ ...app.getMonthToDateTotals(transactions, today) }, {
        income: 30000, expenses: 18000, proceeds: 5000, net: 17000, savingsRate: 40
    });
});

test("savings can be negative even with positive cash flow and use combined income", () => {
    const totals = app.getMonthToDateTotals([
        { Date: "2026-01-01", Type: "Income", Amount: "0.10" },
        { Date: today, Type: "Income", Amount: "0.30" },
        { Date: today, Type: "Expenses", Amount: "0.50" },
        { Date: today, Type: "Loan Proceeds", Amount: 1 }
    ], today);
    assert.equal(totals.net, 0.90);
    assert.equal(totals.savingsRate, -25);
});

test("dashboard keeps the expenses chart, recent history and balance without summary cards", async () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "Dashboard", "Dashboard.html"), "utf8");
    assert.doesNotMatch(html, /data-chart=/);
    assert.match(html, /id="transactionChart"/);
    const elements = Object.fromEntries(Array.from(html.matchAll(/id="([^"]+)"/g), m => [m[1], {}]));
    app.document.getElementById = id => elements[id];
    elements.totalBalance.textContent = "₱123.00";
    app.getTodayDate = () => today;
    app.loadTransactionHistory = async () => ({ transactions });
    app.renderTransactionRows = (body, rows) => { body.rows = rows; };
    const table = {};
    await app.loadTransactions(table, "test");
    assert.equal(elements.recordSummary.textContent, "8 transactions recorded");
    assert.deepEqual(table.rows, transactions.slice(0, 5));
    assert.equal(elements.totalBalance.textContent, "₱123.00");
});

test("Transactions shows the four month-to-date cards above the chart, filters and table", () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "Transactions", "Transactions.html"), "utf8");
    assert.deepEqual(Array.from(html.matchAll(/data-chart="([^"]+)"/g), m => m[1]),
        ["income", "expenses", "net", "savings"]);
    assert.match(html, /summary-grid[\s\S]+id="transactionChart"[\s\S]+transaction-filter-panel[\s\S]+transaction-history/);
    assert.doesNotMatch(html, /pageTotalCount|transaction-summary-grid/);
    const elements = Object.fromEntries(Array.from(html.matchAll(/id="([^"]+)"/g), m => [m[1], {}]));
    app.document.getElementById = id => elements[id];
    app.getTodayDate = () => today;
    app.renderTransactionSummary(transactions);
    assert.equal(elements.totalIncome.textContent, "₱30,000.00");
    assert.equal(elements.totalExpenses.textContent, "₱18,000.00");
    assert.equal(elements.totalNetCashFlow.textContent, "+₱17,000.00");
    assert.match(elements.totalLoanProceeds.textContent, /₱5,000.00/);
    assert.equal(elements.savingsRate.textContent, "40.00%");
    app.renderTransactionSummary([transactions[4]]);
    assert.equal(elements.totalIncome.textContent, "₱0.00");
    assert.equal(elements.totalNetCashFlow.textContent, "-₱3,000.00");
    assert.equal(elements.totalLoanProceeds.textContent, "");
    assert.equal(elements.savingsRate.textContent, "N/A");
});

test("calendar ranges start on Mondays and page across year, quarter and leap-day boundaries", () => {
    assert.equal(app.getWeekStart("2026-01-04"), "2025-12-29");
    assert.equal(app.getWeekStart("2026-01-05"), "2026-01-05");
    assert.deepEqual({ ...app.chartWindow("income", "week", 0, today) },
        { start: "2025-12-15", end: today, interval: "week" });
    assert.equal(app.chartWindow("income", "week", 1, today).end, "2025-12-14");
    assert.deepEqual({ ...app.chartWindow("expenses", "month", 1, "2024-03-31") },
        { start: "2024-02-01", end: "2024-02-29", interval: "month" });
    assert.deepEqual({ ...app.chartWindow("net", "quarter", 1, today) },
        { start: "2025-10-01", end: "2025-12-31", interval: "quarter" });
    assert.deepEqual({ ...app.chartWindow("savings", "year", 0, today) },
        { start: "2021-01-01", end: today, interval: "year" });
});

test("a single-day custom range includes both payments and loan proceeds on that date", () => {
    const range = { start: today, end: today, interval: "custom" };
    const rows = transactions.filter(row => row.Date === today);
    for (const chart of ["income", "net", "savings"]) {
        const points = app.chartSeries(rows, chart, range);
        assert.deepEqual(Array.from(points, p => ({ ...p })), [
            { date: today, end: today, income: 0, expenses: 3000, net: 2000, savings: null }
        ]);
    }
    assert.equal(app.categoryBreakdown(rows, new Set()).total, 300000);
});

test("custom comparisons clip partial calendar weeks and retain the first and last transactions", () => {
    const range = { start: "2025-12-31", end: "2026-01-16", interval: "custom" };
    const rows = [
        { Date: range.start, Type: "Income", Amount: 100 },
        { Date: "2026-01-01", Type: "Expenses", Amount: 30 },
        { Date: "2026-01-16", Type: "Income", Amount: 50 }
    ];
    for (const chart of ["income", "savings"]) {
        const points = app.chartSeries(rows, chart, range);
        assert.deepEqual(Array.from(points, p => [p.date, p.end, p.income, p.expenses, p.savings]), [
            [range.start, "2026-01-04", 100, 30, 70],
            ["2026-01-05", "2026-01-11", 0, 0, null],
            ["2026-01-12", range.end, 50, 0, 100]
        ]);
    }
});

test("long custom cash flow ranges carry balances across partial months and leap day", () => {
    const range = { start: "2023-02-18", end: "2024-03-02", interval: "custom" };
    const points = app.chartSeries([
        { Date: range.start, Type: "Income", Amount: 50 },
        { Date: "2024-02-29", Type: "Expenses", Amount: 10 },
        { Date: range.end, Type: "Loan Proceeds", Amount: 25 }
    ], "net", range);
    assert.equal(points[0].date, range.start);
    assert.equal(points[0].net, 50);
    assert.equal(points.at(-2).end, "2024-02-29");
    assert.equal(points.at(-2).net, 40);
    assert.equal(points.at(-1).end, range.end);
    assert.equal(points.at(-1).net, 65);
});

test("expense categories use actual transaction names, keep every category, and recalculate visible totals", () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({
        Type: "Expenses", Category: "Category " + i, Amount: "1.01"
    }));
    rows.push(
        { Type: "Expenses", Category: "Category 2", Amount: 8.99 },
        { Type: "Expenses", Category: "Pay Loan", Amount: 100 },
        { Type: "Expenses", Category: "Add Loan", Amount: 500 },
        { Type: "Transfer", Category: "Bank Transfer", Amount: 1200 },
        { Type: "Income", Category: "Payroll", Amount: 600 },
        { Type: "Expenses", Amount: 0.01 }
    );
    const full = app.categoryBreakdown(rows, new Set());
    assert.equal(full.total, 21000);
    assert.equal(full.categories.length, 102);
    assert.equal(full.categories[0].name, "Pay Loan");
    const filtered = app.categoryBreakdown(rows, new Set(["Pay Loan", "Uncategorized"]));
    assert.equal(filtered.total, 10999);
    assert.equal(filtered.categories.length, 100);
    assert.equal(filtered.categories[0].cents, 1000);
    assert.equal(app.categoryBreakdown(rows, new Set(full.categories.map(c => c.name))).total, 0);
});

test("the cash flow area carries daily balances forward and starts each period at zero", () => {
    const rows = transactions.filter(row => row.Date >= "2026-01-01" && row.Date <= today);
    const points = app.chartSeries(rows, "net", app.chartWindow("net", "month", 0, today));
    assert.equal(points.length, 19);
    assert.equal(points[0].net, 30000);
    assert.equal(points[3].net, 20000);
    assert.equal(points[4].net, 15000);
    assert.equal(points.at(-1).net, 17000);
    const week = app.chartSeries(rows, "net", app.chartWindow("net", "week", 0, today));
    assert.equal(week.length, 1);
    assert.equal(week[0].net, 2000);
});

test("comparison series use period totals with gaps for no income, including negative and zero rates", () => {
    const rows = [
        { Date: "2025-10-01", Type: "Income", Amount: 10 },
        { Date: "2025-10-31", Type: "Expenses", Amount: 10 },
        { Date: "2025-12-01", Type: "Income", Amount: 10 },
        { Date: "2025-12-31", Type: "Expenses", Amount: 15 },
        { Date: "2026-01-01", Type: "Income", Amount: 30 },
        { Date: today, Type: "Income", Amount: 70 },
        { Date: today, Type: "Expenses", Amount: 80 },
        { Date: today, Type: "Loan Proceeds", Amount: 1000 }
    ];
    for (const interval of ["week", "month", "quarter", "year"]) {
        const range = app.chartWindow("income", interval, 0, today);
        const points = app.chartSeries(rows, "income", range);
        assert.equal(points.length, 6);
        assert.equal(points.at(-1).end, today);
        assert.equal(points.at(-1).income, interval === "week" ? 70 : 100);
        assert.equal(points.at(-1).expenses, 80);
    }
    const savings = app.chartSeries(rows, "savings", app.chartWindow("savings", "month", 0, today));
    assert.deepEqual(Array.from(savings, p => p.savings), [null, null, 0, null, -50, 20]);
});

test("the doughnut follows clockwise shares and ignores its hole and corners", () => {
    const slices = [{ end: 0.35 }, { end: 0.6 }, { end: 1 }];
    const at = (x, y) => app.expenseSliceAt(x, y, 72, 100, slices);
    assert.equal(at(0, -90), slices[0]);
    assert.equal(at(90, 0), slices[0]);
    assert.equal(at(0, 90), slices[1]);
    assert.equal(at(-90, 0), slices[2]);
    assert.equal(at(0, 60), null);
    assert.equal(at(90, 90), null);
});

test("trend tooltips distinguish a period from a single date and zero savings from missing income", () => {
    const point = { date: "2026-01-05", end: "2026-01-11", income: 3000, expenses: 4000.25 };
    const income = app.trendDetail("income", point);
    assert.equal(income.title, "Jan 5, 2026 – Jan 11, 2026");
    assert.deepEqual(Array.from(income.rows, row => row[1]), ["₱3,000.00", "₱4,000.25"]);
    const net = app.trendDetail("net", { date: today, end: today, net: -200.5 });
    assert.equal(net.title, "Jan 19, 2026");
    assert.equal(net.rows[0][1], "-₱200.50");
    const rate = savings => app.trendDetail("savings", { ...point, savings }).rows[0][1];
    assert.equal(rate(null), "N/A (no income)");
    assert.equal(rate(0), "0.00%");
    assert.equal(rate(-12.5), "-12.50%");
});

test("mobile tooltips clear the tap and stay inside the chart width and visible viewport", () => {
    const bounds = { left: 20, right: 300, top: 72, bottom: 560 };
    for (const clientX of [24, 160, 296]) {
        for (const clientY of [76, 320, 556]) {
            const pointer = { clientX, clientY, pointerType: "touch" };
            const { left, top } = app.chartTooltipPosition(pointer, 240, 94, bounds);
            assert.ok(left >= bounds.left && left + 240 <= bounds.right);
            assert.ok(top >= bounds.top && top + 94 <= bounds.bottom);
            assert.ok(top > clientY || top + 94 < clientY);
        }
    }
});
