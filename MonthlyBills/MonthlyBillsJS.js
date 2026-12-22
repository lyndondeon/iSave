// iSave | Monthly Bills

async function setupMonthlyBillsPage() {
    const modal = document.getElementById("monthlyBillModal");
    const form = document.getElementById("monthlyBillForm");
    const cards = document.getElementById("billCards");
    const schedule = document.getElementById("billSchedule");
    if (!modal || !form || !cards || !schedule) return;

    setupSidebar();
    setupLogout();
    const addButton = document.getElementById("addBillButton");
    const submitButton = form.querySelector('button[type="submit"]');
    let user;
    let archived = false;
    let viewing = null;
    let records;
    let payments;
    try {
        const { data, error } = await db.auth.getSession();
        if (error) throw error;
        if (!data.session) {
            window.location.replace("../Login/Login.html");
            return;
        }
        user = data.session.user;
        showUserInfo(user);
        [records, payments] = await Promise.all([loadMonthlyBills(user.id), loadMonthlyBillPayments(user.id)]);
    } catch (error) {
        logError("LOAD MONTHLY BILLS", error);
        cards.textContent = "Unable to load your monthly bills. Refresh the page to try again.";
        document.getElementById("billScheduleCaption").textContent = "Schedule unavailable.";
        document.getElementById("toggleBillSchedule").disabled = true;
        return;
    }

    // Category and amount fields
    const categorySelect = document.getElementById("billCategory");
    const categoryGroup = document.getElementById("billCategoryGroup");
    const otherCategoryGroup = document.getElementById("otherBillCategoryGroup");
    const otherCategoryInput = document.getElementById("otherBillCategory");
    const amountInput = document.getElementById("billAmount");
    const fixedAmountToggle = document.getElementById("fixedBillAmount");
    const amountModeLabel = document.getElementById("billAmountModeLabel");
    const amountHint = document.getElementById("billAmountHint");

    const today = new Date();
    const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    const todayKey = localDateKey(today);
    const upcomingEnd = localDateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7));
    document.getElementById("billMonthLabel").textContent = new Intl.DateTimeFormat("en", {
        month: "long",
        year: "numeric"
    }).format(today);

    // --- Bill form settings ---
    function hideModal() {
        if (!submitButton.disabled) closeDialog(modal, viewing?.button || addButton);
    }

    function updateCategoryInput() {
        const showOtherCategory = categorySelect.value === "Others";
        otherCategoryGroup.hidden = !showOtherCategory;
        categoryGroup.classList.toggle("full-width", !showOtherCategory);
        otherCategoryGroup.classList.toggle("full-width", !showOtherCategory);
        otherCategoryInput.required = showOtherCategory;
        if (!showOtherCategory) otherCategoryInput.value = "";
    }

    function updateAmountMode() {
        const fixed = fixedAmountToggle.checked;
        amountInput.disabled = !fixed;
        amountInput.required = fixed;
        amountInput.value = fixed ? amountInput.value : "";
        amountModeLabel.textContent = fixed ? "Fixed monthly amount" : "Tentative / variable";
        amountHint.hidden = fixed;
    }

    // --- Bill totals ---
    // A null amount means the bill is variable. Count it, but leave it out of fixed totals.
    function fixedTotal(list) {
        return list.reduce((sum, bill) => sum + toCents(bill.amount ?? 0), 0) / 100;
    }

    function billAmountLabel(bill) {
        return bill.amount === null ? "Tentative / Variable" : formatPeso(bill.amount);
    }

    function renderSummary(bills, due) {
        const total = fixedTotal(bills);
        const unpaid = due.filter(bill => !bill.payment);
        const dueTotal = fixedTotal(unpaid);
        const upcoming = bills.filter(bill => {
            const key = localDateKey(bill.date);
            const nextDue = key < todayKey ? monthlyBillDueDate(bill.firstDue, nextMonth) : bill.date;
            if (!nextDue) return false;
            const nextKey = localDateKey(nextDue);
            return nextKey <= upcomingEnd && !payments.has(bill.id + ":" + nextKey);
        });

        document.getElementById("billMonthlyTotal").textContent = formatPeso(total);
        document.getElementById("billDueTotal").textContent = formatPeso(dueTotal);
        document.getElementById("billDueCount").textContent =
            unpaid.length + (unpaid.length === 1 ? " bill due" : " bills due");
        document.getElementById("billCategoryCount").textContent = new Set(
            bills.map(bill => bill.category)
        ).size;
        document.getElementById("billUpcomingCount").textContent = upcoming.length;
        document.getElementById("billScheduledTotal").textContent = formatPeso(dueTotal);
        document.getElementById("billScheduleCaption").textContent = bills.length
            ? unpaid.length + " of " + due.length + " scheduled bills remaining this month."
            : "Add bills to see your monthly schedule.";
        document.getElementById("billListCount").textContent =
            bills.length + (bills.length === 1 ? " bill" : " bills");
    }

    // --- All bill cards ---
    function renderBillCards(bills) {
        cards.replaceChildren();
        if (!bills.length) {
            const empty = createTextElement(
                "p",
                archived ? "No archived bills." : "No monthly bills added yet. Add your first bill to get started.",
                "loan-empty"
            );
            cards.appendChild(empty);
        }
        bills.forEach(bill => {
            const card = document.createElement("article");
            card.className = "loan-card";
            const heading = document.createElement("div");
            heading.className = "loan-card-heading";
            const name = createTextElement("h4", bill.name);
            const category = createTextElement("span", bill.category, "loan-type-pill");
            heading.append(name, category);
            const vendor = createTextElement("p", bill.vendor, "loan-vendor");
            const label = createTextElement("span", "Amount monthly", "loan-balance-label");
            const amount = createTextElement("strong", billAmountLabel(bill), "loan-balance-value");
            const details = document.createElement("div");
            details.className = "loan-card-amounts";
            const dueDate = createTextElement(
                "span",
                (bill.payment ? "Paid · Due " : "Due ") +
                    new Intl.DateTimeFormat("en", {
                        month: "short",
                        day: "numeric",
                        year: "numeric"
                    }).format(bill.date)
            );
            const notes = createTextElement("span", bill.notes || "Monthly recurring");
            details.append(dueDate, notes);
            card.append(heading, vendor);
            if (archived) {
                archiveDetails(card, "Due date", bill.firstDue, bill.record.ClosedDate, bill.record.ClosingReason);
            } else {
                card.append(label, amount, details);
            }
            card.appendChild(viewButton("View Bills", button => openBill(bill, button)));
            cards.appendChild(card);
        });
    }

    // --- Only bills due this month, in date order ---
    function renderBillSchedule(due) {
        schedule.replaceChildren();
        due.sort((a, b) => a.date - b.date).forEach(bill => {
            const row = document.createElement("div");
            row.className = "due-schedule-row";
            const details = document.createElement("div");
            details.className = "due-schedule-details";
            const date = createTextElement(
                "strong",
                new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(bill.date)
            );
            const title = createTextElement("span", bill.name, "due-loan-name");
            const type = createTextElement("small", bill.category + " - " + bill.vendor);
            details.append(date, title, type);
            const label = bill.payment ? "Paid · " + formatPeso(bill.payment.Amount) : billAmountLabel(bill);
            const amount = createTextElement("strong", label);
            row.append(details, amount);
            schedule.appendChild(row);
        });
    }

    function renderBills() {
        const bills = records.filter(r => (r.Status === "closed") === archived).map(record => {
            const date = monthlyBillDueDate(record.Date, today) || new Date(record.Date + "T00:00:00");
            return {
                record,
                id: record.BillID,
                name: record.Name,
                firstDue: record.Date,
                date,
                payment: payments.get(record.BillID + ":" + localDateKey(date)),
                category: record.Category,
                vendor: record.Vendor,
                amount: record.Amount === null ? null : Number(record.Amount),
                notes: record.Notes
            };
        });
        const due = bills.filter(bill => bill.date < nextMonth);
        if (!archived) renderSummary(bills, due);
        document.getElementById("billListCount").textContent = bills.length + (bills.length === 1 ? " bill" : " bills");
        renderBillCards(bills);
        renderBillSchedule(due);
    }

    const pay = document.getElementById("payBill");
    const historyButton = document.getElementById("billHistory");
    const paymentDialog = setupPaymentDialog(user.id, async () => {
        hideModal();
        try {
            payments = await loadMonthlyBillPayments(user.id);
            renderBills();
        } catch (error) {
            logError("REFRESH BILL PAYMENTS", error);
            cards.textContent = "Unable to refresh your payments. Reload this page.";
        }
    });

    // --- Open and close the form ---
    function openBill(bill, button) {
        viewing = bill ? { bill, button } : null;
        form.reset();
        form.querySelectorAll("input, select, textarea").forEach(field => field.disabled = false);
        document.getElementById("monthlyBillTitle").textContent = bill ? "View Bills" : "Monthly Bills";
        modal.querySelector(".modal-header p").textContent = bill ? "Monthly bill details." : "Add a recurring monthly financial obligation.";
        submitButton.hidden = Boolean(bill);
        document.getElementById("cancelBillModal").hidden = Boolean(bill);
        historyButton.hidden = !bill;
        pay.hidden = !bill || archived;
        pay.onclick = null;
        const archive = document.getElementById("archiveItem");
        archive.hidden = !bill || archived;
        if (bill) {
            historyButton.onclick = () => openPaymentHistory(user.id, "bill", bill.record);
            pay.disabled = Boolean(bill.payment);
            pay.onclick = () => paymentDialog.openFromView(billDue(bill.record, bill.date, bill.payment), pay);
            document.getElementById("billName").value = bill.name;
            document.getElementById("billDate").value = bill.firstDue;
            categorySelect.value = bill.category;
            if (!categorySelect.value || bill.category === "Others") {
                categorySelect.value = "Others";
                otherCategoryInput.value = bill.category;
            }
            fixedAmountToggle.checked = bill.amount !== null;
            amountInput.value = bill.amount ?? "";
            document.getElementById("billVendor").value = bill.vendor;
            document.getElementById("billNotes").value = bill.notes || "";
            archive.onclick = () => requestArchive("bill", bill.id, bill.name, user.id, hideModal, async () => {
                records = await loadMonthlyBills(user.id);
                renderBills();
            });
        }
        updateCategoryInput();
        updateAmountMode();
        if (bill) form.querySelectorAll("input, select, textarea").forEach(field => field.disabled = true);
        showDialog(modal);
        form.querySelector(".form-body").scrollTop = 0;
        document.getElementById(bill ? "closeBillModal" : "billName").focus();
    }
    addButton.addEventListener("click", () => openBill());
    setupArchiveView("Monthly Bills", value => {
        archived = value;
        renderBills();
    });
    categorySelect.addEventListener("change", updateCategoryInput);
    fixedAmountToggle.addEventListener("change", updateAmountMode);
    document.getElementById("closeBillModal").addEventListener("click", hideModal);
    document.getElementById("cancelBillModal").addEventListener("click", hideModal);
    modal.addEventListener("click", event => {
        if (event.target === modal) hideModal();
    });

    // --- Save a bill. Supabase sets UserID from the authenticated session. ---
    form.addEventListener("submit", async function (event) {
        event.preventDefault();
        if (viewing || submitButton.disabled) return;

        const bill = {
            Name: getValue("billName"),
            Date: getValue("billDate"),
            Category: categorySelect.value === "Others" ? otherCategoryInput.value.trim() : categorySelect.value,
            Amount: fixedAmountToggle.checked ? amountInput.valueAsNumber : null,
            Vendor: getValue("billVendor"),
            Notes: getValue("billNotes") || null
        };
        if (!bill.Name || !bill.Category || !bill.Vendor || !isValidDateInput(bill.Date)) {
            await showMessage("warning", "Check bill details", "Enter a name, due date, category and vendor.");
            return;
        }
        setButtonLoading(submitButton, true, "Saving...");
        try {
            if (!(await confirmTransactionSession(user.id))) return;
            const { data, error } = await db
                .from("MonthlyBills")
                .insert(bill)
                .select("BillID,Name,Date,Category,Amount,Vendor,Notes")
                .single();
            if (error) throw error;
            records.push(data);
        } catch (error) {
            logError("SAVE MONTHLY BILL", error);
            await showMessage("error", "Bill not saved", error.message || "Check your connection and try again.");
            return;
        } finally {
            setButtonLoading(submitButton, false);
        }
        hideModal();
        renderBills();
    });

    // --- Schedule and keyboard controls ---
    document.getElementById("toggleBillSchedule").addEventListener("click", function () {
        toggleSchedule(this, schedule);
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && !modal.hidden && !isMessageOpen() && !document.querySelector("dialog[open]")) hideModal();
    });

    renderBills();
    addButton.disabled = false;
    window.addEventListener("pageshow", event => {
        if (event.persisted) window.location.reload();
    });
    db.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT" || (session && session.user.id !== user.id)) {
            window.location.replace("../Login/Login.html");
        }
    });
}

// Start after the page elements are ready.
document.addEventListener("DOMContentLoaded", setupMonthlyBillsPage);
