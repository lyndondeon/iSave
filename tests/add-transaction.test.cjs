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
for (const file of ["UniversalJS.js", "AddTransaction/TransactionPreview.js", "AddTransaction/AddTransactionJS.js"]) {
    vm.runInContext(read(file), app, { filename: file });
}

const today = "2026-12-29";
const balance = state => state.accounts.reduce((sum, account) => sum + account.balance, 0);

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

test("seven shortcuts have distinct controls and the preview uses no live transaction handlers", () => {
    const html = read("AddTransaction/AddTransaction.html");
    const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), match => match[1]);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(Array.from(html.matchAll(/data-action="([^"]+)"/g), match => match[1]),
        ["expenses", "transaction", "withdraw", "bills", "goals", "income", "payroll"]);
    for (const file of ["AddTransaction/TransactionPreview.js", "AddTransaction/AddTransactionJS.js"]) {
        assert.doesNotMatch(read(file), /db\.(rpc|from)\(|localStorage|sessionStorage|setup(TransactionModal|PaymentDialog|LoanPaymentModal)\(/);
    }
});

test("amounts accept formatted pesos and reject malformed, negative or fractional centavos", () => {
    assert.equal(app.previewAmount(" 2,000.01 "), 200001);
    assert.equal(app.previewAmount("0.00"), 0);
    for (const text of ["", "-5", "12,34", "2.001", "1e3", "NaN", "1000000000000"]) {
        assert.equal(app.previewAmount(text), null);
    }
});

test("transfers conserve the total, withdrawals include fees and a new preview restores the samples", () => {
    const state = app.createTransactionPreview(today);
    const [payroll, savings, wallet] = state.accounts;
    assert.equal(balance(state), 4685000);
    assert.equal(state.record({ from: payroll.name, to: savings.name, amount: 500000 }), null);
    assert.equal(balance(state), 4685000);
    assert.equal(savings.balance, 2350000);
    assert.equal(state.record({ from: savings.name, amount: 200000, fee: 1850 }), null);
    assert.equal(savings.balance, 2148150);
    assert.equal(state.record({ to: wallet.name, amount: 350000 }), null);
    assert.equal(state.record({ to: payroll.name, amount: 1850000 }), null);
    assert.equal(state.record({ from: wallet.name, amount: 18525 }), null);
    assert.equal(balance(state), 6664625);
    assert.equal(balance(app.createTransactionPreview(today)), 4685000);
});

test("failed submissions leave balances and schedules intact", () => {
    const state = app.createTransactionPreview(today);
    const before = JSON.stringify(state);
    const from = state.accounts[0].name;
    for (const tx of [
        { from, amount: 0 }, { from, amount: 1.2 }, { from, amount: 2, fee: -1 },
        { from, amount: 2400000, fee: 1 }, { from, to: from, amount: 100 },
        { from, to: "Unknown", amount: 100 }, { from, item: state.bills[0], amount: 3000000 },
        { from, item: state.loans[0], installment: state.loans[0].installments[0], amount: 240001 },
        { item: state.goals[2], amount: 2800001 }
    ]) {
        assert.ok(state.record(tx));
        assert.equal(JSON.stringify(state), before);
    }
});

test("fixed and variable bills can be paid once, including cash with no balance change", () => {
    const state = app.createTransactionPreview(today);
    const from = state.accounts[0].name;
    const [internet, power] = state.bills;
    assert.equal(state.record({ item: internet, from, amount: internet.amount }), null);
    assert.ok(internet.paid);
    assert.ok(state.record({ item: internet, from, amount: internet.amount }));
    assert.equal(state.record({ item: power, amount: 235000 }), null);
    assert.ok(power.paid);
    assert.equal(balance(state), 4515100);
});

test("a partial payment reduces only the chosen installment, including at month end", () => {
    const state = app.createTransactionPreview("2026-12-31");
    const item = state.loans[0];
    const from = state.accounts[0].name;
    const installment = item.installments[2];
    assert.equal(installment.due, "2027-02-28");
    assert.equal(state.record({ from, item, installment, amount: 50000 }), null);
    assert.equal(installment.amount, 190000);
    assert.equal(item.installments[0].amount, 240000);
    assert.equal(state.record({ from, item, installment, amount: 190000 }), null);
    assert.equal(item.installments[2].due, "2027-03-31");
    assert.ok(state.record({ from, item, installment, amount: 1 }));
    assert.equal(balance(state), 4445000);
});

test("goal contributions advance the schedule and only bank contributions debit the account", () => {
    const state = app.createTransactionPreview(today);
    const [emergency, trip, laptop] = state.goals;
    assert.equal(state.record({ item: emergency, from: state.accounts[0].name, amount: emergency.amount }), null);
    assert.equal(emergency.saved, 2800000);
    assert.equal(state.record({ item: laptop, amount: 150000 }), null);
    assert.equal(laptop.saved, 1350000);
    assert.equal(balance(state), 4485000);
    for (const due of ["2027-01-31", "2027-02-28", "2027-03-31"]) {
        assert.equal(state.record({ item: trip, amount: trip.amount }), null);
        assert.equal(trip.due, due);
    }
});

test("the empty preview contains one account and no payments or goals", () => {
    const empty = app.createTransactionPreview(today, true);
    assert.equal(empty.accounts.length, 1);
    assert.equal(balance(empty), 2400000);
    assert.equal(empty.bills.length + empty.loans.length + empty.goals.length, 0);
});
