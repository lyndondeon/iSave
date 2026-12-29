// iSave | Calendar

async function setupCalendarPage() {
    const days = document.getElementById("calendarDays");
    if (!days) return;

    setupSidebar();
    setupLogout();

    const monthTitle = document.getElementById("calendarMonth");
    const monthView = document.getElementById("monthView");
    const listView = document.getElementById("listView");
    const monthPanel = document.getElementById("monthPanel");
    const list = document.getElementById("calendarList");
    const filter = document.getElementById("paymentFilter");
    const selectedPayments = document.getElementById("selectedPayments");
    const upcomingPayments = document.getElementById("upcomingPayments");
    const toggleUpcoming = document.getElementById("toggleUpcoming");
    const summaryCards = document.querySelectorAll("[data-summary]");
    let paymentsDialog;
    let user;
    let today = new Date();
    let todayKey = localDateKey(today);
    const typeLabels = { loan: "Loan", bill: "Bill", goal: "Goal" };
    const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });
    const shortMonth = new Intl.DateTimeFormat("en-US", { month: "short" });
    const dayFormat = new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric"
    });
    let selected = today;
    let listMode = false;

    // --- Supabase schedules and posted payments ---
    const content = document.querySelector(".calendar-content");
    const message = document.getElementById("calendarMessage");
    let installments = [];
    let bills = [];
    let goals = [];
    let billPayments = new Map();
    let accounts = [];
    let loading = false;

    function calendarMessage(text) {
        message.textContent = text;
        message.hidden = !text;
        content.classList.toggle("calendar-unavailable", Boolean(text));
    }

    async function refreshCalendar() {
        if (loading) return;
        loading = true;
        content.setAttribute("aria-busy", "true");
        try {
            const [{ loans, schedules, payments }, monthlyBills, postedBills, plans, bankAccounts] = await Promise.all([
                loadLoanData(user.id),
                loadMonthlyBills(user.id),
                loadMonthlyBillPayments(user.id),
                loadGoals(user.id),
                loadUserRows(user.id, "BankAccounts", "BankAccountID,Name,Vendor,Balance", "BankAccountID")
            ]);
            const loansById = new Map(loans.map(loan => [loan.LoanID, loan]));
            const openLoans = new Set(loans
                .filter(loan => loan.Status === "active" && loanRemainingCents(loan, payments) > 0)
                .map(loan => loan.LoanID));
            const paidBySchedule = new Map();
            for (const payment of payments) {
                if (!payment.ScheduleID) continue;
                const previous = paidBySchedule.get(payment.ScheduleID) || 0;
                paidBySchedule.set(payment.ScheduleID, previous + toCents(payment.Amount));
            }

            installments = [];
            for (const schedule of schedules) {
                const loan = loansById.get(schedule.LoanID);
                if (!loan) continue;
                const paid = schedule.completedBeforeImport
                    ? toCents(schedule.AmountDue)
                    : paidBySchedule.get(schedule.ScheduleID) || 0;
                // Closed loans keep their payment history without generating a new balance.
                const total = openLoans.has(loan.LoanID) ? toCents(schedule.AmountDue) : paid;
                if (!total) continue;
                installments.push({
                    type: "loan",
                    loanId: loan.LoanID,
                    scheduleId: schedule.ScheduleID,
                    name: loan.Name,
                    category: loan.Category || "Loan",
                    vendor: loan.Vendor,
                    key: schedule.DueDate,
                    date: new Date(schedule.DueDate + "T00:00:00"),
                    total,
                    paid
                });
            }
            goals = plans;
            bills = monthlyBills;
            billPayments = postedBills;
            accounts = bankAccounts.sort((a, b) => a.Name.localeCompare(b.Name));
            calendarMessage("");
            renderCalendar();
        } catch (error) {
            logError("LOAD CALENDAR", error);
            calendarMessage("Unable to load your calendar. Refresh the page to try again.");
        } finally {
            loading = false;
            content.setAttribute("aria-busy", "false");
        }
    }

    // All amounts are kept in centavos. An unpaid variable bill has no total yet.
    function getMonthPayments() {
        const monthKey = localDateKey(selected).slice(0, 7);
        const items = installments.filter(item => item.key.startsWith(monthKey));
        const through = localDateKey(new Date(selected.getFullYear(), selected.getMonth() + 1, 0));
        for (const goal of goals) {
            items.push(...goalDues(goal, monthKey + "-01", through));
        }
        for (const bill of bills) {
            const date = monthlyBillDueDate(bill.Date, selected);
            if (!date) continue;
            const payment = billPayments.get(bill.BillID + ":" + localDateKey(date));
            if (bill.Status !== "closed" || payment) items.push(billDue(bill, date, payment));
        }
        return items
            .filter(item => filter.value === "all" || item.type === filter.value)
            .map(item => scheduledPayment(item, todayKey))
            .sort((a, b) => a.key.localeCompare(b.key) || a.name.localeCompare(b.name));
    }

    function paymentCount(count) {
        return count + (count === 1 ? " payment" : " payments");
    }

    function paymentAmount(item, group) {
        if (group === "all") return item.closed ? item.paid : item.total;
        if (group === "paid") return item.paid;
        return item.remaining;
    }

    function paymentTotal(items, group) {
        const cents = items.reduce((sum, item) => sum + (paymentAmount(item, group) ?? 0), 0);
        return formatPeso(cents / 100);
    }

    function summaryItems(items, group) {
        if (group === "all") return items;
        if (group === "paid") return items.filter(item => item.paid > 0);
        if (group === "remaining") return items.filter(item => item.status !== "paid" && !item.closed);
        return items.filter(item => item.status === group);
    }

    function renderSummary(items) {
        for (const card of summaryCards) {
            const group = card.dataset.summary;
            const rows = summaryItems(items, group);
            const variable = rows.filter(item => item.total === null).length;
            let hint = paymentCount(rows.length);
            if (variable && (group === "all" || group === "overdue")) {
                hint = variable + (variable === 1 ? " variable amount excluded" : " variable amounts excluded");
            }
            if (group === "remaining" && rows.some(item => item.status === "overdue")) {
                hint = "Includes overdue";
            }
            card.querySelector("strong").textContent = paymentTotal(rows, group);
            card.querySelector("small").textContent = hint;
        }
    }

    // --- Month grid ---
    function renderMonth(items) {
        const year = selected.getFullYear();
        const month = selected.getMonth();
        const offset = new Date(year, month, 1).getDay();
        const lastDay = new Date(year, month + 1, 0).getDate();
        const cellCount = Math.ceil((offset + lastDay) / 7) * 7;
        days.replaceChildren();

        for (let index = 0; index < cellCount; index++) {
            const date = new Date(year, month, index + 1 - offset);
            const key = localDateKey(date);
            const due = items.filter(item => item.key === key);
            const button = document.createElement("button");
            button.type = "button";
            button.className = "calendar-day";
            button.classList.toggle("outside", date.getMonth() !== month);
            button.classList.toggle("has-payments", due.length > 0);
            button.setAttribute("aria-pressed", String(key === localDateKey(selected)));
            if (key === todayKey) button.setAttribute("aria-current", "date");
            const descriptions = due.map(item => typeLabels[item.type] + ", " + item.name + ", " + statusLabels[item.status]);
            button.setAttribute("aria-label", [dayFormat.format(date), ...descriptions].join(", "));
            button.appendChild(createTextElement("span", date.getDate(), "day-number"));
            for (const item of due.slice(0, 3)) {
                const label = document.createElement("span");
                label.className = "day-payment";
                label.dataset.status = item.status;
                label.dataset.kind = item.type;
                label.title = [typeLabels[item.type], item.name, statusLabels[item.status]].join(" · ");
                label.appendChild(createTextElement("span", item.name));
                button.appendChild(label);
            }
            if (due.length > 3) {
                button.appendChild(createTextElement("span", "+" + (due.length - 3) + " more", "day-more"));
            }
            button.addEventListener("click", () => selectDate(date));
            days.appendChild(button);
        }
    }

    function selectDate(date) {
        selected = date;
        renderCalendar();
        days.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
        if (window.matchMedia("(max-width: 1180px)").matches) {
            selectedPayments.closest("section").scrollIntoView({ block: "nearest" });
        }
    }

    // --- Day details, upcoming payments and list view ---
    function paymentIcon(item) {
        const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        const path = document.createElementNS(icon.namespaceURI, "path");
        icon.setAttribute("viewBox", "0 0 24 24");
        icon.setAttribute("aria-hidden", "true");
        const bill = "M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21V3ZM9 8h6M9 12h4";
        const electricity = "M13.5 2L4 14h7l-1 8 10-13h-7.5L13.5 2Z";
        const loan = "M3 3v18h18M7 15v2M12 10v7M17 6v11";
        const goal = "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 12h.01";
        path.setAttribute("d", item.type === "goal" ? goal : item.type === "loan" ? loan : item.category.toLowerCase() === "electricity bill" ? electricity : bill);
        icon.appendChild(path);
        return icon;
    }

    function renderRows(target, items, mode, group) {
        target.replaceChildren();
        if (!items.length) {
            const message = mode === "upcoming" ? "No upcoming payments this month." : "No payments scheduled.";
            target.appendChild(createTextElement("p", message, "calendar-empty"));
            return;
        }
        for (const item of items) {
            const row = document.createElement("button");
            row.type = "button";
            row.className = "calendar-row";
            row.dataset.kind = item.type;
            if (mode === "day") {
                row.appendChild(paymentIcon(item));
            } else {
                const badge = document.createElement("span");
                badge.className = "calendar-date-badge";
                badge.append(createTextElement("small", shortMonth.format(item.date)), item.date.getDate());
                row.appendChild(badge);
            }
            const label = document.createElement("span");
            label.className = "calendar-row-label";
            const showStatus = mode === "list" || (mode === "day" && item.status !== "today");
            const status = item.paid && item.remaining ? "Partially paid · " + statusLabels[item.status] : statusLabels[item.status];
            const kind = typeLabels[item.type];
            const category = item.type === "goal" || item.category === kind ? item.category : kind + " · " + item.category;
            const description = showStatus || item.paid ? category + " · " + status : category;
            label.append(createTextElement("strong", item.name), createTextElement("small", description));
            const cents = group ? paymentAmount(item, group) : item.remaining === 0 ? item.paid : item.remaining;
            const amount = createTextElement("strong", amountLabel(cents));
            if (cents === null) amount.className = "variable";
            row.append(label, amount);
            row.addEventListener("click", () => paymentsDialog.openPayment(item, accounts));
            target.appendChild(row);
        }
    }

    function renderAgenda(items) {
        const key = localDateKey(selected);
        const due = items.filter(item => item.key === key);
        const unpaid = summaryItems(due, "remaining");
        const upcoming = summaryItems(items, "upcoming");
        document.getElementById("selectedDate").textContent = dayFormat.format(selected);
        document.getElementById("calendarTodayLabel").hidden = key !== todayKey;
        renderRows(selectedPayments, due, "day");
        const totalLabel = document.getElementById("dayTotalLabel");
        totalLabel.textContent = key === todayKey ? "Due today" : "Amount due";
        document.getElementById("dayTotal").textContent =
            unpaid.some(item => item.total === null)
                ? (unpaid.every(item => item.total === null) ? "Variable" : paymentTotal(unpaid) + " + variable")
                : paymentTotal(unpaid);
        toggleUpcoming.querySelector("span").textContent = paymentCount(upcoming.length);
        renderRows(upcomingPayments, upcoming, "upcoming");
    }

    function renderCalendar() {
        const items = getMonthPayments();
        monthTitle.textContent = monthFormat.format(selected);
        monthView.setAttribute("aria-pressed", String(!listMode));
        listView.setAttribute("aria-pressed", String(listMode));
        monthPanel.hidden = listMode;
        list.hidden = !listMode;
        renderSummary(items);
        if (listMode) renderRows(list, items, "list");
        else renderMonth(items);
        renderAgenda(items);
    }

    function openSummary(title, items, group) {
        const { openDialog, dialogBody } = paymentsDialog;
        renderRows(dialogBody, items, "list", group);
        openDialog(title, monthTitle.textContent + " · " + paymentCount(items.length));
    }

    // --- Calendar controls ---
    function changeMonth(step) {
        selected = new Date(selected.getFullYear(), selected.getMonth() + step, 1);
        if (localDateKey(selected).slice(0, 7) === todayKey.slice(0, 7)) selected = today;
        renderCalendar();
    }

    document.getElementById("previousMonth").addEventListener("click", () => changeMonth(-1));
    document.getElementById("nextMonth").addEventListener("click", () => changeMonth(1));
    document.getElementById("calendarToday").addEventListener("click", function () {
        selected = today;
        listMode = false;
        renderCalendar();
    });
    monthView.addEventListener("click", function () {
        listMode = false;
        renderCalendar();
    });
    listView.addEventListener("click", function () {
        listMode = true;
        renderCalendar();
    });
    filter.addEventListener("change", renderCalendar);
    for (const card of summaryCards) {
        card.addEventListener("click", function () {
            const items = summaryItems(getMonthPayments(), card.dataset.summary);
            openSummary(card.querySelector("span").textContent, items, card.dataset.summary);
        });
    }
    document.getElementById("viewUpcoming").addEventListener("click", function () {
        openSummary("Up next", summaryItems(getMonthPayments(), "upcoming"));
    });
    toggleUpcoming.addEventListener("click", function () {
        const expanded = upcomingPayments.parentElement.classList.toggle("expanded");
        toggleUpcoming.setAttribute("aria-expanded", String(expanded));
    });

    // --- Signed-in user and initial load ---
    calendarMessage("Loading your payment calendar...");
    try {
        const { data, error } = await db.auth.getSession();
        if (error) throw error;
        if (!data.session) {
            window.location.replace("../Login/Login.html");
            return;
        }
        user = data.session.user;
        showUserInfo(user);
        const loanPayment = setupLoanPaymentModal(user.id, refreshCalendar);
        paymentsDialog = setupPaymentDialog(user.id, refreshCalendar, loanPayment);
        await refreshCalendar();
    } catch (error) {
        logError("LOAD CALENDAR SESSION", error);
        calendarMessage("Unable to open your calendar. Refresh the page to try again.");
        content.setAttribute("aria-busy", "false");
        return;
    }

    // Refresh after returning from Loans, Monthly Bills or another tab.
    function resumeCalendar() {
        if (paymentsDialog.dialog.open || !document.getElementById("loanPaymentModal").hidden) return;
        if (localDateKey(selected) === todayKey) selected = new Date();
        today = new Date();
        todayKey = localDateKey(today);
        refreshCalendar();
    }
    window.addEventListener("pageshow", event => {
        if (event.persisted) resumeCalendar();
    });
    document.addEventListener("visibilitychange", function () {
        if (!document.hidden) resumeCalendar();
    });
    db.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT" || (session && session.user.id !== user.id)) {
            window.location.replace("../Login/Login.html");
        }
    });
}

document.addEventListener("DOMContentLoaded", setupCalendarPage);
