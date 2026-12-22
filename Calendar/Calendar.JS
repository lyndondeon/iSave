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
    const dialog = document.getElementById("calendarDialog");
    const dialogBody = document.getElementById("dialogBody");
    const form = document.getElementById("calendarForm");
    const confirmButton = document.getElementById("confirmCalendarDialog");
    const cancelButton = document.getElementById("cancelCalendarDialog");
    const closeButton = document.getElementById("closeCalendarDialog");
    let user;
    let today = new Date();
    let todayKey = localDateKey(today);
    const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });
    const shortMonth = new Intl.DateTimeFormat("en-US", { month: "short" });
    const dayFormat = new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric"
    });
    const statusLabels = {
        paid: "Paid",
        today: "Due today",
        upcoming: "Upcoming",
        overdue: "Overdue"
    };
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
    let saving = false;
    let loading = false;
    let loanPayment;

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
                loadUserRows(user.id, "BankAccounts", "BankAccountID,Name,Balance", "BankAccountID")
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
            const key = localDateKey(date);
            const payment = billPayments.get(bill.BillID + ":" + key);
            if (bill.Status === "closed" && !payment) continue;
            const amount = payment ? payment.Amount : bill.Amount;
            items.push({
                type: "bill",
                billId: bill.BillID,
                name: bill.Name,
                category: bill.Category,
                vendor: bill.Vendor,
                date,
                key,
                total: amount === null ? null : toCents(amount),
                paid: payment ? toCents(payment.Amount) : 0,
                paymentDate: payment?.PaymentDate
            });
        }
        return items
            .filter(item => filter.value === "all" || item.type === filter.value)
            .map(item => {
                const remaining = item.total === null ? null : Math.max(0, item.total - item.paid);
                let status = "upcoming";
                if (remaining === 0 && (item.type !== "goal" || item.paid)) status = "paid";
                else if (item.key === todayKey) status = "today";
                else if (item.key < todayKey) status = "overdue";
                return { ...item, remaining, status };
            })
            .sort((a, b) => a.key.localeCompare(b.key) || a.name.localeCompare(b.name));
    }

    function paymentCount(count) {
        return count + (count === 1 ? " payment" : " payments");
    }

    function paymentAmount(item, group) {
        if (group === "all") return item.total;
        if (group === "paid") return item.paid;
        return item.remaining;
    }

    function paymentTotal(items, group) {
        const cents = items.reduce((sum, item) => sum + (paymentAmount(item, group) ?? 0), 0);
        return formatPeso(cents / 100);
    }

    function amountLabel(cents) {
        return cents === null ? "Variable" : formatPeso(cents / 100);
    }

    function summaryItems(items, group) {
        if (group === "all") return items;
        if (group === "paid") return items.filter(item => item.paid > 0);
        if (group === "remaining") return items.filter(item => item.status !== "paid");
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
            const descriptions = due.map(item => item.name + ", " + statusLabels[item.status]);
            button.setAttribute("aria-label", [dayFormat.format(date), ...descriptions].join(", "));
            button.appendChild(createTextElement("span", date.getDate(), "day-number"));
            for (const item of due.slice(0, 3)) {
                const label = document.createElement("span");
                label.className = "day-payment";
                label.dataset.status = item.status;
                label.title = item.name;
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
            const description = showStatus || item.paid ? item.category + " · " + status : item.category;
            label.append(createTextElement("strong", item.name), createTextElement("small", description));
            const cents = group ? paymentAmount(item, group) : (item.remaining === 0 ? item.total : item.remaining);
            const amount = createTextElement("strong", amountLabel(cents));
            if (cents === null) amount.className = "variable";
            row.append(label, amount);
            row.addEventListener("click", () => openPayment(item));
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

    // --- Calendar dialogs ---
    function openDialog(title, caption, action, onConfirm) {
        document.getElementById("dialogTitle").textContent = title;
        document.getElementById("dialogCaption").textContent = caption;
        confirmButton.hidden = !action;
        confirmButton.textContent = action || "";
        cancelButton.textContent = action ? "Cancel" : "Close";
        form.onsubmit = function (event) {
            event.preventDefault();
            if (onConfirm) onConfirm();
        };
        dialogBody.scrollTop = 0;
        if (!dialog.open) dialog.showModal();
        document.body.classList.add("no-scroll");
        closeButton.focus();
    }

    function openSummary(title, items, group) {
        renderRows(dialogBody, items, "list", group);
        openDialog(title, monthTitle.textContent + " · " + paymentCount(items.length));
    }

    function addField(id, label, control) {
        const group = document.createElement("div");
        group.className = "form-group";
        const heading = createTextElement("label", label);
        heading.htmlFor = id;
        control.id = id;
        control.className = "input";
        group.append(heading, control);
        dialogBody.appendChild(group);
    }

    function openPayment(item) {
        dialogBody.replaceChildren();
        const paid = item.status === "paid";
        const details = {
            ...(item.type === "goal" ? { Category: item.category } : { Vendor: item.vendor }),
            "Due date": formatDate(item.key),
            Status: statusLabels[item.status],
            Amount: amountLabel(item.total)
        };
        if (item.paymentDate) details[item.type === "goal" ? "Saved on" : "Paid on"] = formatDate(item.paymentDate);
        if (item.paid && !paid) {
            details.Paid = amountLabel(item.paid);
            details.Remaining = amountLabel(item.remaining);
        }
        for (const [label, value] of Object.entries(details)) {
            const row = document.createElement("div");
            row.className = "calendar-detail";
            row.append(createTextElement("span", label), createTextElement("strong", value));
            dialogBody.appendChild(row);
        }
        if (paid) {
            openDialog(item.name, item.category);
        } else if (item.type === "goal") {
            addContributionField(item);
        } else if (item.type === "loan") {
            openDialog(item.name, item.category, "Pay Loan", () => {
                dialog.close();
                loanPayment.open(item.loanId, item.scheduleId);
            });
        } else {
            addBillPaymentFields(item);
        }
    }

    function addContributionField(item) {
        const amount = document.createElement("input");
        amount.type = "number";
        amount.min = "0.01";
        amount.max = "999999999999.99";
        amount.step = "0.01";
        amount.inputMode = "decimal";
        amount.required = true;
        if (item.total) amount.value = (item.total / 100).toFixed(2);
        addField("contributionAmount", "Amount saved (₱)", amount);
        const errorText = createTextElement("p", "", "calendar-payment-error");
        errorText.setAttribute("role", "alert");
        dialogBody.appendChild(errorText);
        openDialog(item.name, "Track savings only. Your account balance stays the same.", "Save contribution", async () => {
            if (saving || !form.reportValidity()) return;
            saving = true;
            cancelButton.disabled = closeButton.disabled = true;
            setButtonLoading(confirmButton, true, "Saving...");
            try {
                const auth = await db.auth.getUser();
                if (auth.data.user?.id !== user.id) throw new Error("Session changed. Sign in again.");
                const { error } = await db.from("GoalContributions").insert({
                    GoalID: item.goalId, DueDate: item.key, Amount: amount.valueAsNumber
                });
                if (error) throw error;
                dialog.close();
                await refreshCalendar();
            } catch (error) {
                errorText.textContent = error.code === "23505" ? "Already saved for this date. Refresh your calendar." : error.message;
                errorText.scrollIntoView({ block: "nearest" });
            } finally {
                saving = false;
                cancelButton.disabled = closeButton.disabled = false;
                setButtonLoading(confirmButton, false);
            }
        });
    }

    function addBillPaymentFields(item) {
        const date = document.createElement("input");
        date.type = "date";
        date.max = getTodayDate();
        date.value = date.max;
        date.required = true;
        addField("billPaymentDate", "Payment date", date);

        const source = document.createElement("select");
        source.required = true;
        source.add(new Option("Select payment source", ""));
        source.add(new Option("Cash", "cash"));
        for (const account of accounts) {
            const label = account.Name + " (" + formatPeso(account.Balance) + ")";
            source.add(new Option(label, account.BankAccountID));
        }
        addField("billPaymentSource", "Payment source", source);

        let amount;
        if (item.total === null) {
            amount = document.createElement("input");
            amount.type = "number";
            amount.min = "0.01";
            amount.max = "999999999999.99";
            amount.step = "0.01";
            amount.inputMode = "decimal";
            amount.required = true;
            addField("billPaymentAmount", "Payment amount (₱)", amount);
        }
        const errorText = createTextElement("p", "", "calendar-payment-error");
        errorText.setAttribute("role", "alert");
        dialogBody.appendChild(errorText);
        openDialog(item.name, item.category + " · Records an expense in Transactions", "Mark as paid", async () => {
            if (saving) return;
            saving = true;
            errorText.textContent = "";
            setButtonLoading(confirmButton, true, "Saving...");
            cancelButton.disabled = true;
            closeButton.disabled = true;
            const payment = {
                p_bill_id: item.billId,
                p_due_date: item.key,
                p_payment_date: date.value,
                p_amount: amount ? amount.valueAsNumber : item.total / 100,
                p_bank_account_id: source.value === "cash" ? null : source.value
            };
            try {
                const { data, error } = await db.auth.getUser();
                if (error || data.user?.id !== user.id) throw new Error("Your session changed. Sign in again.");
                const result = await db.rpc("record_monthly_bill_payment", payment);
                if (result.error) throw result.error;
                dialog.close();
                await refreshCalendar();
                await showMessage("success", "Bill paid", "Your payment was saved in Transactions.");
            } catch (error) {
                if (error.code === "23505") {
                    dialog.close();
                    await refreshCalendar();
                    await showMessage("warning", "Already paid", "This month's payment has already been recorded.");
                } else {
                    logError("RECORD BILL PAYMENT", error);
                    errorText.textContent = error.message || "Unable to record payment. Please try again.";
                    errorText.scrollIntoView({ block: "nearest" });
                }
            } finally {
                saving = false;
                setButtonLoading(confirmButton, false);
                cancelButton.disabled = false;
                closeButton.disabled = false;
            }
        });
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

    closeButton.addEventListener("click", () => dialog.close());
    cancelButton.addEventListener("click", () => dialog.close());
    dialog.addEventListener("cancel", event => {
        if (saving) event.preventDefault();
    });
    dialog.addEventListener("close", function () {
        if (document.getElementById("loanPaymentModal").hidden) {
            document.body.classList.remove("no-scroll");
        }
    });
    dialog.addEventListener("click", function (event) {
        if (saving || event.target !== dialog) return;
        const bounds = dialog.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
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
        loanPayment = setupLoanPaymentModal(user.id, refreshCalendar);
        await refreshCalendar();
    } catch (error) {
        logError("LOAD CALENDAR SESSION", error);
        calendarMessage("Unable to open your calendar. Refresh the page to try again.");
        content.setAttribute("aria-busy", "false");
        return;
    }

    // Refresh after returning from Loans, Monthly Bills or another tab.
    function resumeCalendar() {
        if (saving || dialog.open || !document.getElementById("loanPaymentModal").hidden) return;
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
