// Run with node --test tests/fixed-contribution.test.cjs.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const app = vm.createContext({
    window: { supabase: { createClient: () => ({}) } },
    document: { addEventListener() {} }
});
for (const file of ["UniversalJS.js", "PlansAndGoals/GoalSchedule.js", "PlansAndGoals/PlansAndGoalsJS.js",
    "AddTransaction/TransactionData.js", "PaymentHistory.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), app, { filename: file });
}

const plan = {
    name: "Ipon", category: "Other", type: "fixed", start: "2028-01-31", frequency: "monthly",
    target: null, end: null, auto: false, contribution: 200000
};

test("fixed contributions round-trip without becoming a target and advance after payment", async () => {
    const row = app.goalRow(plan);
    assert.equal(row.ContributionAmount, 2000);
    assert.equal(row.TargetAmount, null);
    assert.equal(row.EndDate, null);
    app.loadUserRows = async (_, table) => table === "Goals" ? [{ ...row, GoalID: 1 }] :
        [{ GoalID: 1, DueDate: plan.start, SavedDate: plan.start, Amount: 2000 }];
    const [goal] = await app.readGoalSchedules("test");
    const next = app.currentGoalDue(goal, plan.start);
    assert.equal(next.key, "2028-02-29");
    assert.equal(next.total, 200000);
    const [item] = app.pendingGoals([goal], plan.start);
    assert.equal(item.amount, next.total);
    assert.equal(item.due, next.key);
    assert.equal(app.goalInstallment(goal, 120).total, 200000);
});

test("fixed and custom plans retain their type and amount through the last due date", async () => {
    for (const type of ["fixed", "custom"]) {
        const row = app.goalRow({ ...plan, type, end: "2028-03-31", contribution: 200015 });
        assert.equal(row.GoalType, type === "fixed" ? "date" : "custom");
        app.loadUserRows = async (_, table) => table === "Goals" ? [row] : [];
        const [goal] = await app.readGoalSchedules("test");
        assert.equal(goal.type, type);
        const dues = app.goalDues(goal, goal.start, "2028-04-30");
        assert.equal(dues.length, 3);
        assert.equal(dues[2].key, goal.end);
        assert.equal(dues.reduce((sum, due) => sum + due.total, 0), 600045);
        const [payment] = app.paymentHistoryRows("goal", goal, [], [
            { Amount: 2000.15, DueDate: goal.end, SavedDate: goal.end, PaymentSource: "Cash" }
        ], new Map(), new Map());
        assert.equal(payment.status, "Fully Paid");
    }
});

test("variable plans stay variable and auto-calculation requires both limits", () => {
    const goal = { ...plan, type: "custom", contribution: null, target: 10000, auto: true };
    assert.equal(app.goalEstimateCents(goal), null);
    goal.end = "2028-03-31";
    assert.equal(app.goalEstimateCents(goal, 1), 3334);
    goal.auto = false;
    assert.equal(app.goalEstimateCents(goal), null);
    assert.equal(app.goalEstimateCents({ ...goal, type: "date", target: null }), null);
});
