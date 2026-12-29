// iSave | Add Transaction
async function setupAddTransaction() {
    const page = document.getElementById("addTransactionPage");
    if (!page) return;
    setupSidebar();
    setupLogout();

    try {
        const { data, error } = await db.auth.getSession();
        if (error) throw error;
        if (!data.session) {
            window.location.replace("../Login/Login.html");
            return;
        }

        showUserInfo(data.session.user);
        // Keep the preview separate from the live forms on Dashboard and Transactions.
        const empty = new URLSearchParams(window.location.search).get("preview") === "empty";
        setupTransactionPreview(page, createTransactionPreview(getTodayDate(), empty));
        page.inert = false;
    } catch (error) {
        logError("ADD TRANSACTION", error);
        await showMessage("error", "Preview unavailable", "Refresh the page to try again.");
    }
}

function setupTransactionPreview(page, preview) {
    const byId = id => document.getElementById(id);
    const app = page.closest(".app");
    const accounts = preview.accounts;
    const accountNames = accounts.map(account => account.name);
    const money = cents => formatPeso(cents / 100);
    const amount = id => previewAmount(getValue(id));
    const dropdowns = new Map();
    let activeModal;
    let trigger;
    let selectedItem;
    let selectedRow;
    let listType;

    function renderBalance() {
        const total = accounts.reduce((sum, account) => sum + account.balance, 0);
        byId("totalBalance").textContent = money(total).replace("₱", "₱\u200a");
        const count = accounts.length === 1 ? "1 account" : "Across " + accounts.length + " accounts";
        byId("accountCount").textContent = count + " · Preview";
    }

    function accountOptions(id, preferred, showBalance = true, allowCash = false) {
        const select = byId(id);
        select.replaceChildren();
        if (allowCash) select.add(new Option("Cash", "Cash"));
        for (const account of accounts) {
            const label = showBalance ? account.name + " (" + money(account.balance) + ")" : account.name;
            select.add(new Option(label, account.name));
        }
        if (accountNames.includes(preferred)) select.value = preferred;
    }

    function dropdown(id, group, maxHeight = 240) {
        const input = byId(id);
        const read = setupSearchableDropdown(input, [group], { showSelection: true, maxHeight });
        dropdowns.set(input, read);
    }

    const bankOptions = {
        label: "Registered banks and e-wallets",
        items: accountNames,
        detail: name => money(accounts.find(account => account.name === name).balance)
    };
    dropdown("sender", bankOptions);
    dropdown("receiver", bankOptions);
    dropdown("expenseCategory", expenseCategories);
    dropdown("payrollCutoff", { label: "Payroll cutoff", items: ["1st", "2nd"] });
    dropdown("withdrawMethod", { label: "Withdrawal method", items: ["ATM", "Over the counter", "Cash-out agent"] });
    dropdown("incomeSource", {
        label: "Income sources",
        items: ["Freelance work", "Business sales", "Interest", "Dividends", "Gifts", "Other income"]
    }, 300);

    // Keep a single dialog open. Back returns to the selected row without losing the search.
    function openModal(id, focus) {
        if (activeModal) activeModal.hidden = true;
        activeModal = byId(id);
        app.inert = true;
        showDialog(activeModal);
        if (!focus) activeModal.querySelector(".form-body").scrollTop = 0;
        (focus || activeModal.querySelector(".modal-close")).focus({ preventScroll: true });
    }

    function closeModal() {
        app.inert = false;
        closeDialog(activeModal, trigger);
        activeModal = null;
    }

    function cancelModal() {
        if (activeModal === byId("paymentModal") || activeModal === byId("loanPaymentModal")) {
            openModal("pickerModal", selectedRow);
        } else {
            closeModal();
        }
    }

    document.addEventListener("keydown", function (event) {
        if (!activeModal || isMessageOpen()) return;
        if (event.key === "Escape") cancelModal();
        if (event.key !== "Tab") return;
        const controls = Array.from(activeModal.querySelectorAll("button, a, input, select, textarea"))
            .filter(control => control.tabIndex >= 0 && !control.disabled && control.getClientRects().length);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (document.activeElement === (event.shiftKey ? first : last)) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus();
        }
    });

    function resetForm(id) {
        const form = byId(id);
        form.reset();
        for (const field of form.querySelectorAll("input, select, textarea")) field.setCustomValidity("");
        for (const date of form.querySelectorAll('input[type="date"]')) date.value = getTodayDate();
    }

    // Temporary sample values can be changed before submitting a form.
    function openAction(action) {
        if (action === "bills" || action === "goals" || (action === "transaction" && accounts.length < 2)) {
            showPicker(action);
            return;
        }
        resetForm(action + "Form");
        switch (action) {
            case "transaction":
                updateTransferDate();
                byId("sender").value = accountNames[0];
                byId("receiver").value = accountNames[1];
                byId("amount").value = "5,000.00";
                byId("purpose").value = "Emergency fund";
                break;
            case "expenses":
                byId("expenseCategory").disabled = false;
                byId("expenseAmount").value = "185.00";
                byId("expenseCategory").value = "Food and Drinks";
                byId("expenseName").value = "Corner Café";
                byId("expenseNotes").value = "Lunch after work";
                byId("expensePaymentSourceToggle").checked = true;
                accountOptions("expenseBank", "GCash", false);
                updateDailyExpenses();
                updateExpenseSource();
                break;
            case "withdraw":
                accountOptions("withdrawAccount", "BPI Savings");
                byId("withdrawMethod").value = "ATM";
                byId("withdrawLocation").value = "BPI · Ayala Center";
                byId("withdrawAmount").value = "2,000.00";
                byId("withdrawFee").value = "0.00";
                updateWithdrawal();
                break;
            case "income":
                byId("incomeSource").value = "Freelance work";
                byId("incomeAmount").value = "3,500.00";
                accountOptions("incomeAccount", "GCash", false, true);
                byId("incomeFrom").value = "Studio Verde";
                byId("incomeNotes").value = "Logo design project";
                break;
            case "payroll":
                byId("payrollCutoff").value = "2nd";
                byId("payrollAmount").value = "18,500.00";
                accountOptions("payrollBank", "BDO Payroll", false);
                break;
        }
        openModal(action + "Modal");
    }

    function updateTransferDate() {
        updateDateInput(byId("todayDateToggle"), byId("transactionDate"), byId("dateHint"),
            "Pick the date of the transaction.");
    }

    function updateDailyExpenses() {
        const daily = byId("dailyExpensesToggle").checked;
        const category = byId("expenseCategory");
        const date = byId("expenseDate");
        if (daily && !category.disabled) {
            category.dataset.previous = category.value;
            date.dataset.previous = date.value;
            category.value = "Daily Expenses";
            date.value = getTodayDate();
        } else if (!daily && category.disabled) {
            category.value = category.dataset.previous;
            date.value = date.dataset.previous;
        }
        category.disabled = date.disabled = daily;
        byId("dailyExpensesState").textContent = daily ? "On" : "Off";
    }

    function updateExpenseSource() {
        const bank = byId("expensePaymentSourceToggle").checked;
        byId("expensePaymentSourceState").textContent = bank ? "Bank / E-Wallet" : "Cash";
        byId("expenseBankGroup").hidden = byId("expenseBank").disabled = !bank;
    }

    function updateWithdrawal() {
        const account = accounts.find(entry => entry.name === byId("withdrawAccount").value);
        const cash = amount("withdrawAmount");
        const fee = getValue("withdrawFee") ? amount("withdrawFee") : 0;
        const valid = account && cash !== null && fee !== null;
        byId("withdrawTotal").textContent = valid ? money(cash + fee) : "—";
        byId("withdrawBalance").textContent = valid ? money(account.balance - cash - fee) : "—";
    }

    byId("todayDateToggle").addEventListener("change", updateTransferDate);
    byId("dailyExpensesToggle").addEventListener("change", updateDailyExpenses);
    byId("expensePaymentSourceToggle").addEventListener("change", updateExpenseSource);
    byId("withdrawForm").addEventListener("input", updateWithdrawal);

    // Pay Bills and Plans and Goals use the same searchable list.
    const tabs = byId("paymentTabs");
    const search = byId("paymentSearch");
    const rows = byId("paymentRows");
    const emptyState = byId("paymentEmpty");
    const lists = {
        bills: {
            label: "monthly bills", heading: "No bills due", message: "You’re all caught up on monthly bills.",
            link: "../MonthlyBills/MonthlyBills.html", button: "View monthly bills"
        },
        loans: {
            label: "loans", heading: "No loan payments due", message: "You have no unpaid installments.",
            link: "../Loans/Loans.html", button: "View loans"
        },
        goals: {
            label: "goals", heading: "No active goals", message: "Create a goal to start saving toward it.",
            link: "../PlansAndGoals/PlansAndGoals.html", button: "Go to Plans and Goals"
        },
        transaction: {
            label: "accounts", heading: "Add a second account",
            message: "You need two registered banks or e-wallets to record a transfer.",
            link: "../Banks/Banks.html", button: "Go to Banks"
        }
    };

    function currentDue(item) {
        return item.installments ? item.installments[0] : item;
    }

    function pendingItems() {
        if (listType === "bills") return preview.bills.filter(bill => !bill.paid);
        if (listType === "loans") return preview.loans.filter(loan => loan.installments.length);
        if (listType === "goals") return preview.goals.filter(goal => goal.saved < goal.target);
        return [];
    }

    function rowIcon(action) {
        return page.querySelector('[data-action="' + action + '"] .summary-icon').cloneNode(true);
    }

    function goalRow(button, goal) {
        button.prepend(rowIcon("goals"));
        const block = document.createElement("div");
        block.className = "goal-choice";
        block.append(button, byId("goalProgress").content.cloneNode(true));
        const percent = Math.round(goal.saved * 100 / goal.target) + "%";
        const short = cents => money(cents).replace(/\.00$/, "");
        block.querySelector(".progress-fill").style.width = percent;
        block.querySelector(".goal-caption span").textContent = short(goal.saved) + " of " + short(goal.target);
        block.querySelector(".goal-caption b").textContent = percent;
        return block;
    }

    function paymentRow(item) {
        const button = byId("paymentRow").content.firstElementChild.cloneNode(true);
        const { due, amount } = currentDue(item);
        const date = new Date(due + "T00:00:00");
        const month = date.toLocaleDateString("en-US", { month: "short" });
        button.querySelector("b").textContent = item.name;
        button.querySelector("small").textContent = item.vendor || "Due " + month + " " + date.getDate();
        const value = button.querySelector("strong");
        value.textContent = amount === null ? "Variable" : money(amount);
        value.classList.toggle("variable", amount === null);
        button.addEventListener("click", function () {
            selectedItem = item;
            selectedRow = button;
            if (listType === "loans") openLoan();
            else openPayment();
        });
        if (listType === "goals") return goalRow(button, item);

        button.classList.add(listType === "loans" ? "purple" : "orange");
        const badge = document.createElement("span");
        badge.className = "calendar-date-badge";
        badge.append(createTextElement("small", month), String(date.getDate()));
        button.prepend(badge);
        return button;
    }

    function renderRows() {
        const query = search.value.trim().toLowerCase();
        const items = pendingItems().sort((a, b) => currentDue(a).due.localeCompare(currentDue(b).due));
        rows.replaceChildren();
        search.parentElement.hidden = rows.hidden = !items.length;
        byId("listLabel").parentElement.hidden = !items.length;
        emptyState.hidden = items.length > 0;
        if (!items.length) {
            const info = lists[listType];
            const icon = listType === "loans" ? byId("loansTab").querySelector("svg") :
                rowIcon(listType).querySelector("svg");
            emptyState.querySelector(".summary-icon").replaceChildren(icon.cloneNode(true));
            emptyState.querySelector("h3").textContent = info.heading;
            emptyState.querySelector("p").textContent = info.message;
            const link = emptyState.querySelector("a");
            link.href = info.link;
            link.textContent = info.button;
            return;
        }
        for (const item of items) {
            const text = [item.name, item.vendor, item.category].join(" ").toLowerCase();
            if (text.includes(query)) rows.appendChild(paymentRow(item));
        }
        if (!rows.childElementCount) {
            rows.appendChild(createTextElement("p", "No matches found.", "loan-empty"));
        }
    }

    function selectList(type) {
        listType = type;
        const loans = type === "loans";
        const goals = type === "goals";
        tabs.hidden = goals || type === "transaction";
        tabs.style.setProperty("--tab", loans ? 1 : 0);
        for (const tab of tabs.children) {
            const selected = tab.id === type + "Tab";
            tab.setAttribute("aria-selected", String(selected));
            tab.tabIndex = selected ? 0 : -1;
        }
        const list = byId("paymentList");
        list.setAttribute("role", tabs.hidden ? "group" : "tabpanel");
        list.setAttribute("aria-labelledby", tabs.hidden ? "pickerTitle" : type + "Tab");
        list.scrollTop = 0;
        search.value = "";
        search.placeholder = "Search " + lists[type].label;
        search.setAttribute("aria-label", search.placeholder);
        byId("listLabel").textContent = goals ? "Active goals" : "Upcoming payments";
        byId("amountLabel").textContent = goals ? "Contribution" : "Amount due";
        renderRows();
    }

    function showPicker(action) {
        selectList(action);
        let title = "Pay Bills";
        let caption = "Choose a monthly bill or loan to pay.";
        if (action === "goals") {
            title = "Plans and Goals";
            caption = emptyState.hidden ? "Choose a goal to record a contribution." : "Track your savings contributions.";
        } else if (action === "transaction") {
            title = "Bank Transfer";
            caption = "Move money between your registered accounts.";
        }
        byId("pickerTitle").textContent = title;
        byId("pickerCaption").textContent = caption;
        openModal("pickerModal");
    }

    byId("billsTab").addEventListener("click", () => selectList("bills"));
    byId("loansTab").addEventListener("click", () => selectList("loans"));
    tabs.addEventListener("keydown", function (event) {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const first = event.key === "Home" || (event.key !== "End" && listType === "loans");
        selectList(first ? "bills" : "loans");
        byId(listType + "Tab").focus();
    });
    search.addEventListener("input", renderRows);

    // A fixed bill or goal shows its scheduled amount. Variable amounts are editable.
    function toggleField(group, field, visible) {
        byId(group).hidden = byId(field).disabled = !visible;
    }

    function updateGoalSource() {
        const bank = byId("goalPaymentSourceToggle").checked;
        byId("paymentCaption").textContent = bank
            ? "The amount will be deducted from your selected account."
            : "Cash adds to your goal without changing your account balance.";
        byId("goalSourceState").textContent = bank ? "Bank / E-Wallet" : "Cash";
        toggleField("paymentAccountGroup", "paymentAccount", bank);
    }

    function openPayment() {
        resetForm("paymentForm");
        const item = selectedItem;
        const goal = listType === "goals";
        const variable = item.amount === null;
        const today = getTodayDate();
        const details = byId("paymentDetails");
        function detail(label, value) {
            const row = document.createElement("div");
            row.className = "calendar-detail";
            row.append(createTextElement("span", label), createTextElement("strong", value));
            details.appendChild(row);
        }
        details.replaceChildren();
        if (goal) detail("Category", "Goal · " + item.category);
        else detail("Vendor", item.vendor);
        detail("Due date", formatDate(item.due));
        detail("Status", item.due === today ? "Due today" : item.due < today ? "Overdue" : "Upcoming");
        if (!variable || !goal) detail("Amount", variable ? "Variable" : money(item.amount));

        byId("paymentTitle").textContent = item.name;
        byId("paymentForm").querySelector('button[type="submit"]').textContent = goal ? "Save contribution" : "Mark as paid";
        byId("paymentAccountGroup").querySelector("label").textContent = goal ? "Select Bank / E-Wallet" : "Payment source";
        toggleField("goalAmountRow", "goalAmountDue", goal && variable);
        toggleField("billAmountGroup", "billPaymentAmount", !goal && variable);
        toggleField("billDateGroup", "billPaymentDate", !goal);
        byId("goalSourceRow").hidden = !goal;
        if (goal) {
            accountOptions("paymentAccount", "BDO Payroll");
            byId("goalAmountDue").value = "1,500.00";
            byId("goalPaymentSourceToggle").checked = !variable;
            updateGoalSource();
        } else {
            byId("paymentCaption").textContent = item.category + " · Records an expense in Transactions";
            byId("billPaymentDate").max = today;
            byId("billPaymentAmount").value = "2,350.00";
            accountOptions("paymentAccount", variable ? "BPI Savings" : "GCash", true, true);
            toggleField("paymentAccountGroup", "paymentAccount", true);
        }
        openModal("paymentModal");
    }

    byId("goalPaymentSourceToggle").addEventListener("change", updateGoalSource);

    // Loan vendor and month determine the installment available for manual or automatic payment.
    const loanSelect = byId("paymentLoanSelect");
    const monthSelect = byId("paymentMonthSelect");
    const auto = byId("autoPaymentToggle");
    const loanAmount = byId("loanPaymentAmount");

    function updateLoanDate() {
        updateDateInput(byId("loanPaymentTodayToggle"), byId("loanPaymentDate"), byId("loanPaymentDateHint"),
            "Pick the actual date of this payment.");
    }

    function updateInstallment() {
        const due = selectedItem.installments[monthSelect.selectedIndex];
        loanAmount.readOnly = auto.checked;
        loanAmount.setCustomValidity("");
        if (auto.checked) loanAmount.value = money(due.amount).replace("₱", "");
        byId("paymentAmountHint").textContent = "Remaining installment: " + money(due.amount) + ".";
    }

    function updateLoan() {
        selectedItem = preview.loans[loanSelect.value];
        monthSelect.replaceChildren();
        let balance = 0;
        for (const installment of selectedItem.installments) {
            balance += installment.amount;
            monthSelect.add(new Option(formatDate(installment.due), installment.due));
        }
        byId("paymentLoanBalance").value = money(balance);
        loanAmount.value = "";
        updateInstallment();
    }

    function openLoan() {
        resetForm("loanPaymentForm");
        updateLoanDate();
        accountOptions("payInAccount", "BDO Payroll");
        loanSelect.replaceChildren();
        preview.loans.forEach(function (loan, index) {
            if (!loan.installments.length) return;
            const label = loan.name + " – " + money(loan.monthly) + "/month";
            loanSelect.add(new Option(label, index, false, loan === selectedItem));
        });
        auto.checked = true;
        updateLoan();
        openModal("loanPaymentModal");
    }

    byId("loanPaymentTodayToggle").addEventListener("change", updateLoanDate);
    loanSelect.addEventListener("change", updateLoan);
    monthSelect.addEventListener("change", function () {
        loanAmount.value = "";
        updateInstallment();
    });
    auto.addEventListener("change", updateInstallment);

    // Only the preview's balances and outstanding amounts change. No transaction is sent or stored.
    function account(id) {
        const field = byId(id);
        return field.disabled || field.value === "Cash" ? null : field.value;
    }

    function readTransaction(form) {
        switch (form.id) {
            case "transactionForm":
                return { from: account("sender"), to: account("receiver"), amount: amount("amount") };
            case "expensesForm":
                return { from: account("expenseBank"), amount: amount("expenseAmount") };
            case "withdrawForm":
                return { from: account("withdrawAccount"), amount: amount("withdrawAmount"),
                    fee: getValue("withdrawFee") ? amount("withdrawFee") : 0 };
            case "incomeForm":
                return { to: account("incomeAccount"), amount: amount("incomeAmount") };
            case "payrollForm":
                return { to: account("payrollBank"), amount: amount("payrollAmount") };
            case "loanPaymentForm":
                return { from: account("payInAccount"), amount: amount("loanPaymentAmount"),
                    item: selectedItem, installment: selectedItem.installments[monthSelect.selectedIndex] };
            case "paymentForm":
                return { from: account("paymentAccount"), item: selectedItem,
                    amount: selectedItem.amount ?? amount(listType === "goals" ? "goalAmountDue" : "billPaymentAmount") };
        }
    }

    function validateFields(form) {
        for (const field of form.querySelectorAll("input:enabled, textarea:enabled")) {
            if (field.required && !field.value.trim()) {
                field.setCustomValidity("Fill in this field.");
            } else if (dropdowns.has(field)) {
                const value = dropdowns.get(field)();
                if (value) field.value = value;
                else field.setCustomValidity("Choose an option from the list.");
            } else if (field.hasAttribute("data-money") && field.value.trim()) {
                const cents = previewAmount(field.value);
                if (cents === null || (field.required && cents === 0)) {
                    field.setCustomValidity("Enter a valid amount with up to two decimal places.");
                }
            }
        }
        return form.reportValidity();
    }

    async function submitPreview(event) {
        event.preventDefault();
        const form = event.currentTarget;
        if (!activeModal || !activeModal.contains(form) || isMessageOpen() || !validateFields(form)) return;
        const problem = preview.record(readTransaction(form));
        if (problem) {
            const modal = activeModal;
            modal.inert = true;
            await showMessage("warning", "Check transaction", problem);
            modal.inert = false;
            form.querySelector('button[type="submit"]').focus();
            return;
        }
        renderBalance();
        closeModal();
        app.inert = true;
        await showMessage("success", "Transaction saved", "Preview only. Refresh to reset the sample data.");
        app.inert = false;
        trigger.focus();
    }

    for (const button of page.querySelectorAll("[data-action]")) {
        button.addEventListener("click", function () {
            trigger = button;
            openAction(button.dataset.action);
        });
    }
    for (const modal of document.querySelectorAll(".modal-overlay:not(#profileModal)")) {
        modal.querySelector(".modal-close").addEventListener("click", closeModal);
        modal.querySelector(".button-secondary")?.addEventListener("click", cancelModal);
        modal.addEventListener("click", function (event) {
            if (event.target === modal) closeModal();
        });
        const form = modal.querySelector("form");
        if (!form) continue;
        form.addEventListener("submit", submitPreview);
        form.addEventListener("input", event => event.target.setCustomValidity(""));
        form.addEventListener("change", event => event.target.setCustomValidity(""));
    }
    renderBalance();
}

document.addEventListener("DOMContentLoaded", setupAddTransaction);
