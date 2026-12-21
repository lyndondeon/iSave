// iSave | Goals and Plans (local preview)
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
    if (!goal.auto || !goal.target || !goal.end) return null;
    const count = goalDueCount(goal, goal.end);
    if (!count) return null;
    // Distribute leftover centavos so the whole schedule adds up to the target.
    const fraction = (goal.target % count) / count;
    return Math.floor(goal.target / count)
        + Math.round(fraction * (index + 1)) - Math.round(fraction * index);
}

function goalFrequencyText(goal) {
    const date = new Date(goal.start + "T00:00:00");
    const day = date.getDate();
    const suffix = (day >= 11 && day <= 13) ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[day % 10] || "th");
    const ordinal = day + suffix;
    const weekday = date.toLocaleDateString("en", { weekday: "long" });
    const annualDate = date.toLocaleDateString("en", { month: "short", day: "numeric" });
    switch (goal.frequency) {
        case "weekly": return ["Every " + weekday, "Due every " + weekday + "."];
        case "monthly": return ["Every " + ordinal, "Due on the " + ordinal + " of each month."];
        case "yearly": return ["Every " + annualDate, "Due every year on " + annualDate + "."];
        default: {
            const interval = goalIntervals[goal.frequency].months + " months";
            return ["Every " + interval, "Due every " + interval + " on the " + ordinal + "."];
        }
    }
}

// Example cards are never written to storage or added to personal totals.
function previewGoals() {
    return [
        {
            name: "Japan Trip", category: "Travel", frequency: "monthly", start: "2026-12-25",
            end: "2027-12-25", target: 13000000, auto: true
        },
        {
            name: "Safety Net", category: "Emergency", frequency: "weekly", start: "2026-09-28",
            target: 5000000, contributions: {
                "2026-10-05": 450000, "2026-11-02": 450000, "2026-11-16": 450000,
                "2026-12-07": 150000, "2026-12-14": 150000, "2026-12-21": 150000
            }
        },
        {
            name: "Tuition Fund", category: "Education", frequency: "monthly", start: "2026-09-30",
            end: "2027-06-30", contributions: { "2026-09-30": 400000, "2026-10-30": 400000, "2026-11-30": 400000 }
        }
    ];
}

function goalCard(goal, saved, next, done) {
    const card = document.createElement("article");
    card.className = "loan-card";
    const heading = document.createElement("div");
    heading.className = "loan-card-heading";
    heading.append(createTextElement("h4", goal.name), createTextElement("span", goal.category, "loan-type-pill"));
    const interval = goalIntervals[goal.frequency];
    const frequency = interval.label + " · " + goalFrequencyText(goal)[0];
    const label = goal.target ? "Saved toward " + formatPeso(goal.target / 100) : "Total saved";
    const details = document.createElement("div");
    details.className = "loan-card-amounts";
    const estimate = goalEstimateCents(goal);
    const note = estimate !== null ? formatPeso(estimate / 100) + " / " + interval.unit
        : goal.end ? "Ends " + formatDate(goal.end) : "No end date";
    const status = done ? "Completed" : next ? "Due " + formatDate(next) : "No further dues";
    details.append(createTextElement("span", status), createTextElement("span", note));
    card.append(
        heading, createTextElement("p", frequency, "loan-vendor"),
        createTextElement("span", label, "loan-balance-label"),
        createTextElement("strong", formatPeso(saved / 100), "loan-balance-value"), details
    );
    return card;
}

function goalScheduleRow({ date, goal, amount, paid }) {
    const row = document.createElement("div");
    row.className = "due-schedule-row";
    const details = document.createElement("div");
    details.className = "due-schedule-details";
    details.append(
        createTextElement("strong", formatDate(date).split(",")[0]),
        createTextElement("span", goal.name, "due-loan-name"),
        createTextElement("small", goal.category + " · " + goalIntervals[goal.frequency].label)
    );
    row.append(details, createTextElement("strong", (paid ? "Saved · " : "") + amount));
    return row;
}

function renderGoals(records, today = new Date()) {
    const goals = records.length ? records : previewGoals();
    const todayKey = localDateKey(today);
    const year = today.getFullYear();
    const month = today.getMonth();
    const previousMonthEnd = localDateKey(new Date(year, month, 0));
    const last = localDateKey(new Date(year, month + 1, 0));
    const upcomingEnd = localDateKey(new Date(year, month, today.getDate() + 7));
    const cards = document.getElementById("goalCards");
    const schedule = document.getElementById("goalSchedule");
    const rows = [];
    const categories = new Set();
    let total = 0, active = 0, upcoming = 0, monthly = 0;
    cards.replaceChildren();

    for (const goal of goals) {
        const contributions = goal.contributions || {};
        const saved = Object.values(contributions).reduce((sum, value) => sum + value, 0);
        const done = (goal.target && saved >= goal.target) || (goal.end && goal.end < todayKey);
        total += saved;
        if (!done) {
            active++;
            categories.add(goal.category);
        }

        // Jump straight to this month, even if the goal started years ago.
        const startIndex = goalDueCount(goal, previousMonthEnd);
        const endIndex = goalDueCount(goal, last > upcomingEnd ? last : upcomingEnd);
        let next = "";
        for (let index = startIndex; index < endIndex; index++) {
            const date = goalDueDate(goal, index);
            const paid = contributions[date];
            if (!done && !paid && date >= todayKey) {
                if (!next) next = date;
                if (date <= upcomingEnd) upcoming++;
            }
            if (date <= last) {
                const amount = paid ?? goalEstimateCents(goal, index);
                rows.push({ date, goal, paid, amount: amount === null ? "Variable" : formatPeso(amount / 100) });
                monthly += paid || 0;
            }
        }
        if (!done && !next) {
            const date = goalDueDate(goal, endIndex);
            if (!goal.end || date <= goal.end) next = date;
        }
        cards.appendChild(goalCard(goal, saved, next, done));
    }

    rows.sort((a, b) => a.date.localeCompare(b.date));
    schedule.replaceChildren(...rows.map(goalScheduleRow));
    if (!rows.length) schedule.appendChild(createTextElement("p", "No contributions due this month.", "loan-empty"));
    const paidCount = rows.filter(row => row.paid).length;
    const next = rows.find(row => row.date >= todayKey && !row.paid);
    const monthName = today.toLocaleDateString("en", { month: "long" });
    const set = (id, value) => { document.getElementById(id).textContent = value; };
    set("goalMonthLabel", monthName + " " + year);
    set("goalTotalSaved", formatPeso(total / 100));
    set("goalMonthSaved", formatPeso(monthly / 100));
    set("goalContributionCount", paidCount + (paidCount === 1 ? " contribution" : " contributions") + " in " + monthName);
    set("goalActiveCount", active);
    set("goalCategoryCount", categories.size + (categories.size === 1 ? " category" : " categories"));
    set("goalUpcomingCount", upcoming);
    set("goalListCount", goals.length + (goals.length === 1 ? " goal" : " goals"));
    set("goalScheduledTotal", paidCount + " of " + rows.length);
    set("goalScheduleCaption", next
        ? "Next due on " + formatDate(next.date).split(",")[0] + " · " + next.goal.name + " · " + next.amount
        : "No upcoming contributions this month.");
    const percent = rows.length ? Math.round(paidCount / rows.length * 100) : 0;
    document.querySelector(".progress-track").setAttribute("aria-valuenow", percent);
    document.querySelector(".progress-fill").style.width = percent + "%";
}

// Target amount and estimates are stored in centavos, independent of display formatting.
function parseGoalAmount(value) {
    const text = value.trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) return null;
    const cents = toCents(text.replaceAll(",", ""));
    return cents > 0 && cents <= 99999999999999 ? cents : null;
}

function setupGoalForm(saveGoal) {
    const byId = id => document.getElementById(id);
    const form = byId("goalForm");
    const modal = byId("goalModal");
    const addButton = byId("addGoalButton");
    const name = byId("goalName");
    const start = byId("goalStart");
    const frequency = byId("goalFrequency");
    const setAmount = byId("setAmount");
    const amount = byId("goalAmount");
    const setDate = byId("setDate");
    const duration = byId("goalDuration");
    const unit = byId("durationUnit");
    const end = byId("goalEnd");
    const auto = byId("autoCalculate");
    const estimate = byId("goalEstimate");
    const type = form.elements.goalType;
    const number = new Intl.NumberFormat("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    let manualDate = false;

    function readGoal() {
        return {
            name: name.value.trim(), category: byId("goalCategory").value, type: type.value,
            start: start.value, frequency: frequency.value,
            target: setAmount.checked ? parseGoalAmount(amount.value) : null,
            end: setDate.checked ? end.value : null,
            auto: auto.checked && !auto.disabled
        };
    }

    function calculateEnd() {
        const count = duration.valueAsNumber;
        end.value = start.value && start.validity.valid && count > 0 && Number.isInteger(count)
            ? shiftGoalDate(start.value, count, unit.value) : "";
    }

    // An exact date can fall between whole weeks or months. Keep the date in that case.
    function calculateDuration() {
        duration.value = "";
        if (!start.value || !end.value || end.value <= start.value) return;
        const months = goalMonthDifference(start.value, end.value);
        if (months > 0 && shiftGoalDate(start.value, months, "months") === end.value) {
            const years = unit.value === "years" && months % 12 === 0;
            unit.value = years ? "years" : "months";
            duration.value = years ? months / 12 : months;
        } else {
            const weeks = (Date.parse(end.value) - Date.parse(start.value)) / 604800000;
            if (Number.isInteger(weeks)) {
                unit.value = "weeks";
                duration.value = weeks;
            }
        }
    }

    function updatePreview() {
        const goal = readGoal();
        name.setCustomValidity(name.value && !goal.name ? "Enter a goal name." : "");
        amount.setCustomValidity(setAmount.checked && amount.value && !goal.target
            ? "Enter an amount from ₱0.01 to ₱999,999,999,999.99 with up to two decimal places." : "");
        end.min = start.value;
        start.nextElementSibling.textContent = formatDate(start.value);
        end.nextElementSibling.textContent = setDate.checked ? formatDate(end.value) : "No end date";
        byId("frequencyHint").textContent = start.value ? goalFrequencyText(goal)[1] : "";
        const hints = {
            amount: "Ends when you reach your target amount. There is no deadline.",
            date: "Ends on the selected date. Save any amount each time.",
            custom: "Ends when you reach the target amount or the end date, whichever comes first."
        };
        let hint = hints[type.value];
        if (type.value === "custom" && (!setAmount.checked || !setDate.checked)) {
            hint = setAmount.checked ? hints.amount : setDate.checked ? hints.date : "Save any amount with no deadline.";
        }
        byId("typeHint").textContent = hint;
        estimate.value = number.format((goalEstimateCents(goal) ?? 0) / 100);
        let message;
        if (!setAmount.checked && !setDate.checked) message = "Set a target amount and end date to calculate an estimate.";
        else if (!setAmount.checked) message = "Set a target amount to calculate the amount per contribution.";
        else if (!setDate.checked) message = "Set an end date to calculate the amount per contribution.";
        else if (!goal.auto) message = "Auto-calculate is off. Choose how much to save on each due date.";
        else if (!goal.start || !goal.end || goal.end < goal.start) message = "Choose an end date on or after the start date.";
        else {
            const count = goalDueCount(goal, goal.end);
            message = count === 1 ? "One contribution on " + formatDate(goal.start) + "."
                : count + " " + goalIntervals[goal.frequency].label.toLowerCase()
                    + " contributions, including your first on " + formatDate(goal.start) + ".";
        }
        byId("estimateHint").textContent = message;
    }

    function updateLocks() {
        amount.disabled = !setAmount.checked;
        amount.placeholder = amount.disabled ? "" : "0.00";
        if (amount.disabled) amount.value = "";
        end.disabled = duration.disabled = unit.disabled = !setDate.checked;
        if (end.disabled) {
            duration.value = end.value = "";
            manualDate = false;
        } else if (!duration.value && !manualDate) {
            duration.value = "12";
            unit.value = "months";
            calculateEnd();
        }
        auto.disabled = amount.disabled || end.disabled;
        if (auto.disabled) auto.checked = false;
        estimate.disabled = !auto.checked;
    }

    form.addEventListener("input", event => {
        const field = event.target;
        if (field.name === "goalType") {
            setAmount.checked = type.value !== "date";
            setDate.checked = type.value !== "amount";
            auto.checked = type.value === "custom";
            updateLocks();
        } else if (field === setAmount || field === setDate) {
            type.value = "custom";
            updateLocks();
        } else if (field === auto) {
            estimate.disabled = !auto.checked;
        } else if (field === end) {
            manualDate = true;
            calculateDuration();
        } else if (field === start && manualDate) {
            calculateDuration();
        } else if (field === start || field === duration || field === unit) {
            manualDate = false;
            calculateEnd();
        }
        updatePreview();
    });
    amount.addEventListener("focus", () => {
        if (parseGoalAmount(amount.value)) amount.value = amount.value.replaceAll(",", "");
    });
    amount.addEventListener("blur", () => {
        const cents = parseGoalAmount(amount.value);
        if (cents) amount.value = number.format(cents / 100);
    });

    function hide() {
        document.querySelector(".app").inert = false;
        closeDialog(modal, addButton);
    }

    addButton.addEventListener("click", () => {
        form.reset();
        manualDate = false;
        start.value = getTodayDate();
        updateLocks();
        calculateEnd();
        updatePreview();
        showDialog(modal);
        document.querySelector(".app").inert = true;
        form.querySelector(".form-body").scrollTop = 0;
        name.focus({ preventScroll: true });
    });
    byId("cancelGoalModal").addEventListener("click", hide);
    byId("closeGoalModal").addEventListener("click", hide);
    modal.addEventListener("click", event => {
        if (event.target === modal) hide();
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && !modal.hidden && !isMessageOpen()) hide();
    });

    form.addEventListener("submit", event => {
        event.preventDefault();
        updatePreview();
        if (form.reportValidity() && saveGoal(readGoal())) hide();
    });
}

function setupGoalsAndPlans() {
    setupSidebar();
    const addButton = document.getElementById("addGoalButton");
    const schedule = document.getElementById("goalSchedule");
    let storageKey;

    function readLocalGoals() {
        const goals = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
        if (!Array.isArray(goals)) throw new Error("Invalid local goals");
        return goals;
    }

    function refresh() {
        try {
            renderGoals(readLocalGoals());
            addButton.disabled = false;
        } catch {
            addButton.disabled = true;
            document.getElementById("goalCards").textContent = "Cannot load goals. Check your browser storage settings.";
        }
    }

    setupGoalForm(goal => {
        try {
            const goals = readLocalGoals();
            goals.push(goal);
            localStorage.setItem(storageKey, JSON.stringify(goals));
            renderGoals(goals);
            return true;
        } catch {
            showMessage("error", "Goal not saved", "Check your browser storage settings and available space, then try again.");
            return false;
        }
    });

    document.getElementById("toggleGoalSchedule").addEventListener("click", function () {
        toggleSchedule(this, schedule);
    });
    window.addEventListener("storage", event => {
        if (event.key === storageKey || event.key === null) refresh();
    });
    window.addEventListener("pageshow", event => {
        if (event.persisted) window.location.reload();
    });

    // Reuse the app shell's current identity only to keep browser drafts separate.
    function openWorkspace(user) {
        const key = "iSave.goals.v1." + (user?.id || "preview");
        if (key === storageKey) return;
        if (storageKey) {
            window.location.reload();
            return;
        }
        storageKey = key;
        if (user) showUserInfo(user);
        refresh();
    }

    if (db?.auth) {
        setupLogout();
        db.auth.onAuthStateChange((event, session) => {
            if (event === "SIGNED_OUT") window.location.replace("../Login/Login.html");
            else openWorkspace(session?.user);
        });
    } else {
        openWorkspace();
        document.getElementById("logoutButton").addEventListener("click", () => {
            window.location.href = "../Login/Login.html";
        });
    }
}

document.addEventListener("DOMContentLoaded", setupGoalsAndPlans);
