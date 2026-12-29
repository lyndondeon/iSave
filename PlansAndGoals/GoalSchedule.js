const goalIntervals = {
    weekly: { months: 0, label: "Weekly", unit: "week" },
    monthly: { months: 1, label: "Monthly", unit: "month" },
    quarterly: { months: 3, label: "Quarterly", unit: "quarter" },
    semiannual: { months: 6, label: "Semiannual", unit: "6 months" },
    yearly: { months: 12, label: "Yearly", unit: "year" }
};

// ISO dates represent calendar days. UTC arithmetic avoids daylight-saving offsets.
function shiftGoalDate(start, count, unit) {
    const date = new Date(start);
    if (unit === "weeks") {
        date.setUTCDate(date.getUTCDate() + count * 7);
    } else {
        const day = date.getUTCDate();
        date.setUTCMonth(date.getUTCMonth() + count * (unit === "years" ? 12 : 1) + 1, 0);
        date.setUTCDate(Math.min(day, date.getUTCDate()));
    }
    return Number.isFinite(date.getTime()) && date.getUTCFullYear() <= 9999
        ? date.toISOString().slice(0, 10) : "";
}

function goalMonthDifference(start, end) {
    return (Number(end.slice(0, 4)) - Number(start.slice(0, 4))) * 12
        + Number(end.slice(5, 7)) - Number(start.slice(5, 7));
}

// Always count from the first due date so Jan 31 -> Feb 28 -> Mar 31.
function goalDueDate(goal, index) {
    const months = goalIntervals[goal.frequency].months;
    return months ? shiftGoalDate(goal.start, index * months, "months")
        : shiftGoalDate(goal.start, index, "weeks");
}

// The first contribution is due on the start date, and an exact final due date counts.
function goalDueCount(goal, through) {
    const end = goal.end && goal.end < through ? goal.end : through;
    if (end < goal.start) return 0;
    const months = goalIntervals[goal.frequency].months;
    if (!months) return Math.floor((Date.parse(end) - Date.parse(goal.start)) / 604800000) + 1;
    const last = Math.floor(goalMonthDifference(goal.start, end) / months);
    return last + (goalDueDate(goal, last) <= end ? 1 : 0);
}

function goalEstimateCents(goal, index = 0) {
    if (goal.contribution != null) return goal.contribution;
    if (!goal.auto || !goal.target || !goal.end) return null;
    const count = goalDueCount(goal, goal.end);
    if (!count) return null;
    // Distribute leftover centavos so the whole schedule adds up to the target.
    const fraction = (goal.target % count) / count;
    return Math.floor(goal.target / count)
        + Math.round(fraction * (index + 1)) - Math.round(fraction * index);
}

// Shared by Plans and Goals and Calendar. Keep all savings calculations in centavos.
async function loadGoals(userId) {
    const { error } = await db.rpc("archive_item", { p_kind: "expired_goals", p_id: null, p_reason: null });
    if (error) throw error;
    return readGoalSchedules(userId);
}

// The transaction picker must not archive goals just because it was opened.
async function readGoalSchedules(userId) {
    const [goals, entries] = await Promise.all([
        loadUserRows(userId, "Goals", "*", "GoalID"),
        loadUserRows(userId, "GoalContributions", "ContributionID,GoalID,DueDate,SavedDate,Amount,PaymentSource,AccountName", "ContributionID")
    ]);
    const byGoal = new Map();
    for (const payment of entries) {
        if (!byGoal.has(payment.GoalID)) byGoal.set(payment.GoalID, {});
        byGoal.get(payment.GoalID)[payment.DueDate] = {
            cents: toCents(payment.Amount), date: payment.SavedDate,
            source: payment.PaymentSource, accountName: payment.AccountName
        };
    }
    return goals.map(row => ({
        id: row.GoalID, name: row.Name, category: row.Category,
        type: row.GoalType === "date" && row.ContributionAmount != null ? "fixed" : row.GoalType,
        frequency: row.Frequency, start: row.StartDate, end: row.EndDate,
        target: row.TargetAmount === null ? null : toCents(row.TargetAmount), auto: row.AutoCalculate,
        contribution: row.ContributionAmount == null ? null : toCents(row.ContributionAmount),
        closed: row.Status === "closed", closedDate: row.ClosedDate, reason: row.ClosingReason,
        contributions: byGoal.get(row.GoalID) || {}
    }));
}

function goalInstallment(goal, index) {
    const key = goalDueDate(goal, index);
    if (!key || (goal.end && key > goal.end)) return null;
    const saved = goal.contributions[key];
    if (goal.closed && !saved) return null;
    // A saved amount is the full amount only for variable installments.
    const total = goalEstimateCents(goal, index) ?? saved?.cents ?? null;
    return {
        type: "goal", goalId: goal.id, name: goal.name, category: "Goal · " + goal.category,
        key, date: new Date(key + "T00:00:00"), total, closed: goal.closed,
        paid: saved?.cents || 0, paymentDate: saved?.date,
        paymentSource: saved?.source, accountName: saved?.accountName
    };
}

function goalDues(goal, from, through) {
    const previous = new Date(from + "T00:00:00");
    previous.setDate(previous.getDate() - 1);
    const count = goalDueCount(goal, through);
    const rows = [];
    for (let i = goalDueCount(goal, localDateKey(previous)); i < count; i++) {
        const due = goalInstallment(goal, i);
        if (due && (due.total !== 0 || due.paid)) rows.push(due);
    }
    return rows;
}

// The card and Pay Goal use the same occurrence. Keep the current installment
// available after its due day, then advance past any prepaid installments.
function currentGoalDue(goal, today) {
    if (goal.closed) return null;
    let index = Math.max(0, goalDueCount(goal, today) - 1);
    let due = goalInstallment(goal, index);
    while (due && due.total !== null && due.paid >= due.total) {
        due = goalInstallment(goal, ++index);
    }
    return due;
}
