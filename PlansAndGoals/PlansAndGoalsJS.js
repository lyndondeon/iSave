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
    const note = done ? "" : estimate !== null ? formatPeso(estimate / 100) + " / " + interval.unit
        : goal.end ? "Ends " + formatDate(goal.end) : "No end date";
    const status = done ? "Closed" : next ? "Due " + formatDate(next) : "No further dues";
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
    const upcoming = active.flatMap(goal => goalDues(goal, todayKey, localDateKey(until))).filter(due => !due.paid);
    cards.replaceChildren();
    for (const goal of visible) {
        const previous = new Date(today);
        previous.setDate(previous.getDate() - 1);
        let index = goalDueCount(goal, localDateKey(previous));
        let next = goalDueDate(goal, index);
        while (next && goal.contributions[next]) next = goalDueDate(goal, ++index);
        if (goal.end && next > goal.end) next = "";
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
// Target amount and estimates are stored in centavos, independent of display formatting.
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

    let viewing = null;
    let saving = false;
    const submit = form.querySelector("[type=submit]");
    const archive = byId("archiveItem");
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
        byId("cancelGoalModal").textContent = goal ? "Close" : "Cancel";
        archive.hidden = !goal || goal.closed;
        if (goal) {
            name.value = goal.name;
            byId("goalCategory").value = goal.category;
            frequency.value = goal.frequency;
            type.value = goal.type;
            setAmount.checked = goal.target !== null;
            amount.value = goal.target ? number.format(goal.target / 100) : "";
            setDate.checked = Boolean(goal.end);
            end.value = goal.end || "";
            auto.checked = goal.auto;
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
        if (event.key === "Escape" && !modal.hidden && !isMessageOpen() && !byId("archiveDialog")) hide();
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
    return {
        Name: goal.name, Category: goal.category, StartDate: goal.start, Frequency: goal.frequency,
        GoalType: goal.type, TargetAmount: goal.target === null ? null : goal.target / 100,
        EndDate: goal.end, AutoCalculate: goal.auto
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

    // Offer only drafts from this account. Keep the local copy and prevent duplicate imports.
    try {
        const drafts = JSON.parse(localStorage.getItem("iSave.goals.v1." + user.id) || "[]");
        const pending = drafts.map((goal, i) => ({ ...goalRow(goal), DraftKey: "v1-" + i }))
            .filter(row => !goals.some(goal => goal.draftKey === row.DraftKey));
        if (!pending.length || !window.confirm("Import " + pending.length + " locally saved goal(s) to this account?")) return;
        if (!(await confirmTransactionSession(user.id))) return;
        const result = await db.from("Goals").insert(pending);
        if (result.error) throw result.error;
        await refresh();
    } catch {
        await showMessage("warning", "Local goals", "Local drafts could not be imported. Your original browser copy is unchanged.");
    }
}

document.addEventListener("DOMContentLoaded", setupPlansAndGoals);
