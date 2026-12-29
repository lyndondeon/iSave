// iSave | Plans and Goals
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

function goalCard(goal, saved, due, done) {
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
    const estimate = due?.total ?? goalEstimateCents(goal);
    const note = done ? "" : estimate !== null ? formatPeso(estimate / 100) + " / " + interval.unit
        : goal.end ? "Ends " + formatDate(goal.end) : "No end date";
    const status = done ? "Closed" : due ? "Due " + formatDate(due.key) : "No further dues";
    details.append(createTextElement("span", status), createTextElement("span", note));
    card.append(
        heading, createTextElement("p", frequency, "loan-vendor"),
        createTextElement("span", label, "loan-balance-label"),
        createTextElement("strong", formatPeso(saved / 100), "loan-balance-value"), details
    );
    return card;
}

function renderGoals(goals, archived, openGoal) {
    const today = new Date();
    const todayKey = localDateKey(today);
    const monthKey = todayKey.slice(0, 7);
    const until = new Date(today);
    until.setDate(today.getDate() + 7);
    const cards = document.getElementById("goalCards");
    const active = goals.filter(goal => !goal.closed);
    const visible = goals.filter(goal => goal.closed === archived);
    const categories = new Set(active.map(goal => goal.category));
    const saved = goals.flatMap(goal => Object.values(goal.contributions));
    const monthly = saved.filter(item => item.date.startsWith(monthKey));
    const total = items => items.reduce((sum, item) => sum + item.cents, 0);
    const upcoming = active.flatMap(goal => goalDues(goal, todayKey, localDateKey(until)))
        .filter(due => due.total === null || due.paid < due.total);
    cards.replaceChildren();
    for (const goal of visible) {
        const next = currentGoalDue(goal, todayKey);
        const card = goalCard(goal, total(Object.values(goal.contributions)), next, goal.closed);
        if (goal.closed) archiveDetails(card, "Start date", goal.start, goal.closedDate, goal.reason);
        card.appendChild(viewButton("View Goal", button => openGoal(goal, button)));
        cards.appendChild(card);
    }
    if (!visible.length) cards.appendChild(createTextElement("p", archived ? "No archived goals." :
        "No active goals. Add a goal to get started.", "loan-empty"));
    const month = today.toLocaleDateString("en", { month: "long" });
    const set = (id, value) => { document.getElementById(id).textContent = value; };
    set("goalMonthLabel", month + " " + today.getFullYear());
    set("goalTotalSaved", formatPeso(total(saved) / 100));
    set("goalMonthSaved", formatPeso(total(monthly) / 100));
    set("goalContributionCount", monthly.length + (monthly.length === 1 ? " contribution" : " contributions") + " in " + month);
    set("goalActiveCount", active.length);
    set("goalCategoryCount", categories.size + (categories.size === 1 ? " category" : " categories"));
    set("goalUpcomingCount", upcoming.length);
    set("goalListCount", visible.length + (visible.length === 1 ? " goal" : " goals"));
}
// Keep both amount inputs in centavos until the database boundary.
function parseGoalAmount(value) {
    const text = value.trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) return null;
    const cents = toCents(text.replaceAll(",", ""));
    return cents > 0 && cents <= 99999999999999 ? cents : null;
}

function setupGoalForm(userId, refresh) {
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
            auto: auto.checked,
            contribution: estimate.disabled ? null : parseGoalAmount(estimate.value)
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
        const goal = viewing?.goal ?? readGoal();
        const count = goal.start && goal.end && goal.end >= goal.start ? goalDueCount(goal, goal.end) : 0;
        const custom = goal.type === "custom";
        const project = custom && !setAmount.checked && setDate.checked && (!viewing || goal.contribution != null);
        const projected = count * (goal.contribution ?? 0);
        const amountError = "Enter an amount from ₱0.01 to ₱999,999,999,999.99 with up to two decimal places.";
        name.setCustomValidity(name.value && !goal.name ? "Enter a goal name." : "");
        amount.setCustomValidity(setAmount.checked && amount.value && !goal.target ? amountError : "");
        estimate.setCustomValidity(!estimate.disabled && estimate.value && !goal.contribution ? amountError :
            project && !Number.isSafeInteger(projected) ? "Reduce the amount or shorten the duration." : "");
        // A projection must never become a target that closes a date-only plan early.
        byId("targetLabel").textContent = project ? "Target amount (projected)" : "Target amount";
        if (!setAmount.checked) {
            amount.value = project && Number.isSafeInteger(projected) ? number.format(projected / 100)
                : custom && !setDate.checked ? "0.00" : "";
        }
        if (estimate.disabled) {
            const cents = goal.contribution ?? (count ? goalEstimateCents(goal) : null);
            estimate.value = cents == null ? "" : number.format(cents / 100);
            estimate.placeholder = goal.auto && setDate.checked ? "0.00" : "Variable";
        }
        end.min = start.value;
        start.nextElementSibling.textContent = formatDate(start.value);
        end.nextElementSibling.textContent = setDate.checked ? formatDate(end.value) : "No end date";
        byId("frequencyHint").textContent = start.value ? goalFrequencyText(goal)[1] : "";
        let hint;
        if (goal.type === "fixed") {
            hint = viewing ? "The same amount is due on each scheduled date."
                : "Enter the amount to save each time. Turn on Set date to choose a duration or end date.";
        } else if (setAmount.checked && setDate.checked) hint = "Ends when you reach the target amount or the end date, whichever comes first.";
        else if (setAmount.checked) hint = "Ends when you reach your target amount. There is no deadline.";
        else if (setDate.checked) hint = "Ends on the selected date. There is no required total.";
        else hint = "Save regularly with no target amount or deadline.";
        byId("typeHint").textContent = hint;
        let message;
        if (!estimate.disabled && !goal.contribution) message = "Enter the amount to save on each due date.";
        else if (goal.contribution && !setDate.checked) message = "The same amount is due every " + goalIntervals[goal.frequency].unit + ".";
        else if (goal.auto && !setDate.checked) message = "Without an end date, the amount cannot be calculated. Choose how much to save each time.";
        else if (!goal.auto && !goal.contribution) message = "Choose how much to save on each due date.";
        else if (!count) message = "Choose an end date on or after the start date.";
        else {
            message = count === 1 ? "One contribution on " + formatDate(goal.start) + "."
                : count + " " + goalIntervals[goal.frequency].label.toLowerCase()
                    + " contributions, including your first on " + formatDate(goal.start) + ".";
        }
        byId("estimateHint").textContent = message;
    }

    function updateLocks() {
        const custom = type.value === "custom";
        const fixed = type.value === "fixed";
        setAmount.closest("label").hidden = auto.closest("label").hidden = !custom;
        setDate.closest("label").hidden = !custom && !fixed;
        setAmount.disabled = auto.disabled = !custom;
        setDate.disabled = !custom && !fixed;
        auto.checked = viewing ? viewing.goal.auto : custom && setAmount.checked;

        const manual = fixed || (custom && !auto.checked);
        if (manual && estimate.disabled) estimate.value = "";
        estimate.disabled = !manual || Boolean(viewing);
        estimate.required = !estimate.disabled;
        if (manual) estimate.placeholder = "0.00";

        if (amount.disabled && setAmount.checked) amount.value = "";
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
    }

    form.addEventListener("input", event => {
        const field = event.target;
        if (field.name === "goalType") {
            setAmount.checked = type.value === "amount" || type.value === "custom";
            setDate.checked = type.value === "date" || type.value === "custom";
            updateLocks();
        } else if (field === setAmount || field === setDate || field === auto) {
            // A custom plan takes either a target or a contribution as input.
            if (field === auto) setAmount.checked = auto.checked;
            updateLocks();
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
    for (const field of [amount, estimate]) {
        field.addEventListener("focus", () => {
            if (parseGoalAmount(field.value)) field.value = field.value.replaceAll(",", "");
        });
        field.addEventListener("blur", () => {
            const cents = parseGoalAmount(field.value);
            if (cents) field.value = number.format(cents / 100);
        });
    }

    let viewing = null;
    let saving = false;
    const submit = form.querySelector("[type=submit]");
    const archive = byId("archiveItem");
    const pay = byId("payGoal");
    const historyButton = byId("goalHistory");
    const paymentDialog = setupPaymentDialog(userId, () => {
        hide();
        return refresh();
    });
    function hide() {
        if (saving) return;
        document.querySelector(".app").inert = false;
        closeDialog(modal, viewing?.button || addButton);
    }

    function openGoal(goal, button) {
        viewing = goal ? { goal, button } : null;
        form.reset();
        form.querySelectorAll("input, select").forEach(field => field.disabled = false);
        manualDate = Boolean(goal);
        start.value = goal?.start || getTodayDate();
        byId("goalTitle").textContent = goal ? "View Goal" : "Add Goal";
        modal.querySelector(".modal-header p").textContent = goal ? "Savings plan details." : "Choose when to save and how your goal ends.";
        submit.hidden = Boolean(goal);
        byId("cancelGoalModal").hidden = Boolean(goal);
        historyButton.hidden = !goal;
        pay.hidden = !goal || goal.closed;
        pay.onclick = null;
        archive.hidden = !goal || goal.closed;
        if (goal) {
            historyButton.onclick = () => openPaymentHistory(userId, "goal", goal);
            const due = currentGoalDue(goal, getTodayDate());
            pay.disabled = !due;
            pay.onclick = () => paymentDialog.openFromView(due, pay);
            name.value = goal.name;
            byId("goalCategory").value = goal.category;
            frequency.value = goal.frequency;
            type.value = goal.type;
            setAmount.checked = goal.target !== null;
            amount.value = goal.target ? number.format(goal.target / 100) : "";
            setDate.checked = Boolean(goal.end);
            end.value = goal.end || "";
            calculateDuration();
            archive.onclick = () => requestArchive("goal", goal.id, goal.name, userId, hide, refresh,
                !goal.target && goal.end === getTodayDate());
        }
        updateLocks();
        if (!goal) calculateEnd();
        updatePreview();
        if (goal) form.querySelectorAll("input, select").forEach(field => field.disabled = true);
        showDialog(modal);
        document.querySelector(".app").inert = true;
        form.querySelector(".form-body").scrollTop = 0;
        (goal ? byId("closeGoalModal") : name).focus({ preventScroll: true });
    }

    addButton.addEventListener("click", () => openGoal());
    byId("cancelGoalModal").addEventListener("click", hide);
    byId("closeGoalModal").addEventListener("click", hide);
    modal.addEventListener("click", event => {
        if (event.target === modal) hide();
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && !modal.hidden && !isMessageOpen() && !document.querySelector("dialog[open]")) hide();
    });

    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (viewing || saving) return;
        updatePreview();
        if (!form.reportValidity()) return;
        saving = true;
        setButtonLoading(submit, true, "Saving...");
        try {
            if (!(await confirmTransactionSession(userId))) return;
            const { error } = await db.from("Goals").insert(goalRow(readGoal()));
            if (error) throw error;
        } catch (error) {
            await showMessage("error", "Goal not saved", error.message);
            return;
        } finally {
            saving = false;
            setButtonLoading(submit, false);
        }
        hide();
        await refresh();
    });
    return openGoal;
}

function goalRow(goal) {
    // The existing schema stores fixed plans with an end date as dated plans.
    const storedType = goal.type === "fixed" && goal.end ? "date" : goal.type;
    return {
        Name: goal.name, Category: goal.category, StartDate: goal.start, Frequency: goal.frequency,
        GoalType: storedType, TargetAmount: goal.target === null ? null : goal.target / 100,
        EndDate: goal.end, AutoCalculate: goal.auto,
        ContributionAmount: goal.contribution == null ? null : goal.contribution / 100
    };
}

async function setupPlansAndGoals() {
    setupSidebar();
    setupLogout();
    const { data, error } = await db.auth.getSession();
    if (error || !data.session) return window.location.replace("../Login/Login.html");
    const user = data.session.user;
    showUserInfo(user);
    let goals = [];
    let archived = false;
    const openGoal = setupGoalForm(user.id, refresh);
    setupArchiveView("Plans and Goals", value => {
        archived = value;
        renderGoals(goals, archived, openGoal);
    });
    async function refresh() {
        try {
            goals = await loadGoals(user.id);
            renderGoals(goals, archived, openGoal);
            document.getElementById("addGoalButton").disabled = false;
        } catch (error) {
            logError("LOAD GOALS", error);
            document.getElementById("goalCards").textContent = "Unable to load your goals. Refresh to try again.";
        }
    }
    db.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT" || (session && session.user.id !== user.id)) window.location.replace("../Login/Login.html");
    });
    window.addEventListener("pageshow", event => {
        if (event.persisted) window.location.reload();
    });
    await refresh();
}

document.addEventListener("DOMContentLoaded", setupPlansAndGoals);
