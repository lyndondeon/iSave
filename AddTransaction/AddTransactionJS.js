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

        const user = data.session.user;
        showUserInfo(user);
        db.auth.onAuthStateChange((event, session) => {
            if (event === "SIGNED_OUT" || (session && session.user.id !== user.id)) {
                window.location.replace("../Login/Login.html");
            }
        });
        await setupTransactionActions(page, user.id);
        page.inert = false;
    } catch (error) {
        logError("ADD TRANSACTION", error);
        await showMessage("error", "Add Transaction unavailable", "Refresh the page to try again.");
    }
}

async function setupTransactionActions(page, userId) {
    const byId = id => document.getElementById(id);
    const app = page.closest(".app");
    const money = cents => formatPeso(cents / 100);
    const amount = id => transactionAmount(getValue(id));
    const dropdowns = new Map();
    let accounts = [];
    let cashAccount;
    let choices = {};
    let activeModal;
    let trigger;
    let selectedItem;
    let selectedRow;
    let listType;
    let operationId;
    let saving = false;
    let loading = false;

    async function refreshAccounts() {
        accounts = await loadTransactionAccounts(userId);
        cashAccount = accounts.find(account => account.cash);
        bankOptions.items = accounts.filter(account => !account.cash).map(account => account.name);
        const total = accounts.reduce((sum, account) => sum + account.balance, 0);
        byId("totalBalance").textContent = money(total).replace("₱", "₱\u200a");
        byId("accountCount").textContent = accounts.length === 1 ? "1 account" : "Across " + accounts.length + " accounts";
    }

    function accountOptions(id, showBalance = true, allowCash = false) {
        const select = byId(id);
        const options = id === "expenseBank" || id === "withdrawAccount"
            ? accounts.filter(account => !account.cash) : accounts;
        const prompt = new Option(options.length || allowCash ? "Select an account" : "No registered accounts", "");
        prompt.disabled = true;
        select.replaceChildren(prompt);
        if (allowCash && !cashAccount) select.add(new Option("Cash", "cash"));
        for (const account of options) {
            const label = showBalance ? account.name + " (" + money(account.balance) + ")" : account.name;
            select.add(new Option(label, account.id));
        }
        select.value = "";
    }

    function dropdown(id, group, maxHeight = 240) {
        const input = byId(id);
        const read = setupSearchableDropdown(input, [group], { showSelection: true, maxHeight });
        dropdowns.set(input, read);
    }

    const bankOptions = {
        label: "Registered banks and e-wallets",
        items: [],
        detail: name => money(accounts.find(account => account.name === name).balance)
    };
    dropdown("sender", bankOptions);
    dropdown("receiver", bankOptions);
    dropdown("expenseCategory", expenseCategories);
    dropdown("payrollCutoff", { label: "Payroll cutoff", items: ["1st", "2nd"] });
    const depositToggle = byId("depositToggle");
    const methodOptions = { label: "", items: [] };
    dropdown("withdrawMethod", methodOptions);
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
        if (saving) return;
        app.inert = false;
        closeDialog(activeModal, trigger);
        activeModal = null;
    }

    function cancelModal() {
        if (saving) return;
        if (activeModal === byId("paymentModal") || activeModal === byId("loanPaymentModal")) {
            openModal("pickerModal", selectedRow);
        } else {
            closeModal();
        }
    }

    document.addEventListener("keydown", function (event) {
        if (!activeModal || saving || isMessageOpen()) return;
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
        operationId = createOperationId();
        for (const field of form.querySelectorAll("input, select, textarea")) field.setCustomValidity("");
        for (const date of form.querySelectorAll('input[type="date"]')) date.value = date.max = getTodayDate();
    }

    async function openAction(button) {
        if (loading || saving || activeModal) return;
        const action = button.dataset.action;
        trigger = button;
        loading = true;
        app.inert = true;
        button.setAttribute("aria-busy", "true");
        try {
            // Use fresh account IDs and balances even after returning from another tab.
            const tasks = [refreshAccounts()];
            if (action === "bills") tasks.push(loadPaymentChoices(userId, "bills"), loadPaymentChoices(userId, "loans"));
            if (action === "goals") tasks.push(loadPaymentChoices(userId, "goals"));
            const [, items, loans] = await Promise.all(tasks);
            if (action === "goals" || action === "bills") {
                choices = { [action]: items, loans };
                showPicker(action);
                return;
            }
            if (action === "transaction" && bankOptions.items.length < 2) {
                showPicker(action);
                return;
            }
            if ((action === "withdraw" && !bankOptions.items.length) ||
                (action === "payroll" && !accounts.length)) {
                await showMessage("info", "Account required", "Add a bank or e-wallet on the Banks page first.");
                return;
            }
            resetForm(action + "Form");
            switch (action) {
                case "transaction":
                    updateTransferDate();
                    break;
                case "expenses":
                    byId("expenseCategory").disabled = false;
                    accountOptions("expenseBank", false);
                    updateDailyExpenses();
                    updateExpenseSource();
                    break;
                case "withdraw":
                    accountOptions("withdrawAccount");
                    updateCashMode();
                    break;
                case "income":
                    accountOptions("incomeAccount", false, true);
                    break;
                case "payroll":
                    accountOptions("payrollBank", false);
                    break;
            }
            openModal(action + "Modal");
        } catch (error) {
            logError("LOAD TRANSACTION OPTIONS", error);
            await showMessage("error", "Unable to load options", "Check your connection and try again.");
        } finally {
            loading = false;
            if (!activeModal) app.inert = false;
            button.removeAttribute("aria-busy");
        }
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

    function updateCashMode() {
        const deposit = depositToggle.checked;
        byId("depositState").textContent = deposit ? "On" : "Off";
        byId("withdrawTitle").textContent = deposit ? "Deposit" : "Withdraw";
        byId("withdrawCaption").textContent = deposit
            ? (cashAccount ? "Cash covers the deposit and any fee." : "Cash is untracked. Only the receiving balance will change.")
            : "Record cash taken out of a registered account.";
        byId("withdrawAccount").labels[0].textContent = deposit ? "Deposit to" : "Withdraw from";
        byId("withdrawAmount").labels[0].textContent = deposit ? "Cash deposited" : "Cash withdrawn";
        byId("cashFeeLabel").textContent = deposit ? "Deposit fee" : "Withdrawal fee";
        byId("cashTotalLabel").textContent = deposit ? "Total cash needed" : "Total deducted";
        byId("cashBalanceLabel").textContent = deposit ? "Balance after deposit" : "Balance after withdrawal";
        byId("cashRemainingRow").hidden = !deposit || !cashAccount;
        byId("withdrawForm").querySelector('button[type="submit"]').textContent =
            deposit ? "Save deposit" : "Save withdrawal";

        methodOptions.label = deposit ? "Deposit method" : "Withdrawal method";
        methodOptions.items = deposit
            ? ["Cash deposit machine", "Over the counter", "Cash-in agent"]
            : ["ATM", "Over the counter", "Cash-out agent"];
        const method = byId("withdrawMethod");
        method.labels[0].textContent = methodOptions.label;
        method.placeholder = "Select a " + methodOptions.label.toLowerCase();
        const list = byId("withdrawMethodOptions");
        list.setAttribute("aria-label", methodOptions.label);
        list.replaceChildren();
        for (const field of [method, byId("withdrawFee")]) {
            field.value = "";
            field.setCustomValidity("");
        }
        updateCashEstimate();
    }

    function updateCashEstimate() {
        const account = accounts.find(entry => entry.id === byId("withdrawAccount").value);
        const cash = amount("withdrawAmount");
        const fee = getValue("withdrawFee") ? amount("withdrawFee") : 0;
        const valid = account && cash !== null && fee !== null;
        byId("withdrawTotal").textContent = valid ? money(cash + fee) : "—";
        byId("withdrawBalance").textContent = valid
            ? money(depositToggle.checked ? account.balance + cash : account.balance - cash - fee) : "—";
        byId("cashRemaining").textContent = valid && depositToggle.checked && cashAccount
            ? money(cashAccount.balance - cash - fee) : "—";
    }

    byId("todayDateToggle").addEventListener("change", updateTransferDate);
    byId("dailyExpensesToggle").addEventListener("change", updateDailyExpenses);
    byId("expensePaymentSourceToggle").addEventListener("change", updateExpenseSource);
    depositToggle.addEventListener("change", updateCashMode);
    byId("withdrawForm").addEventListener("input", updateCashEstimate);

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
        // Unscheduled loans accept a manual payment up to the outstanding balance.
        return item.installments?.[0] || item;
    }

    function rowIcon(action) {
        return page.querySelector('[data-action="' + action + '"] .summary-icon').cloneNode(true);
    }

    function goalRow(button, goal) {
        button.prepend(rowIcon("goals"));
        const block = document.createElement("div");
        block.className = "goal-choice";
        block.append(button, byId("goalProgress").content.cloneNode(true));

        const short = cents => money(cents).replace(/\.00$/, "");
        if (goal.target === null) {
            block.querySelector(".progress-track").remove();
            block.querySelector(".goal-caption span").textContent = short(goal.saved) + " saved";
            return block;
        }
        const percent = Math.round(goal.saved * 100 / goal.target) + "%";
        block.querySelector(".progress-fill").style.width = percent;
        block.querySelector(".goal-caption span").textContent = short(goal.saved) + " of " + short(goal.target);
        block.querySelector(".goal-caption b").textContent = percent;
        return block;
    }

    function paymentRow(item) {
        const button = byId("paymentRow").content.firstElementChild.cloneNode(true);
        const { due, amount } = currentDue(item);
        const date = due ? new Date(due + "T00:00:00") : null;
        const month = date?.toLocaleDateString("en-US", { month: "short" });
        button.querySelector("b").textContent = item.name;
        button.querySelector("small").textContent = item.vendor || "Due " + formatDate(due);
        const value = button.querySelector("strong");
        value.textContent = !due ? money(item.balance) : amount === null ? "Variable" : money(amount);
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
        if (!date) badge.textContent = "—";
        else badge.append(createTextElement("small", month), String(date.getDate()));
        button.prepend(badge);
        return button;
    }

    function renderRows() {
        const query = search.value.trim().toLowerCase();
        const items = (choices[listType] || []).slice().sort((a, b) =>
            (currentDue(a).due || "9999").localeCompare(currentDue(b).due || "9999"));
        rows.replaceChildren();
        search.parentElement.hidden = rows.hidden = !items.length;
        byId("listLabel").parentElement.hidden = !items.length;
        emptyState.hidden = items.length > 0;
        if (!items.length) {
            const info = lists[listType];
            const icon = listType === "loans" ? byId("loansTab").querySelector("svg") :
                rowIcon(listType).querySelector("svg");
            emptyState.querySelector(".summary-icon").replaceChildren(icon.cloneNode(true));
            emptyState.querySelector("h3").textContent = listType === "transaction" && !bankOptions.items.length
                ? "Add your accounts" : info.heading;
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
        const bank = Boolean(cashAccount) || byId("goalPaymentSourceToggle").checked;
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
        byId("paymentAccountGroup").querySelector("label").textContent = goal && !cashAccount
            ? "Select Bank / E-Wallet" : "Payment source";
        toggleField("goalAmountRow", "goalAmountDue", goal && variable);
        toggleField("billAmountGroup", "billPaymentAmount", !goal && variable);
        toggleField("billDateGroup", "billPaymentDate", !goal);
        byId("goalSourceRow").hidden = !goal || Boolean(cashAccount);
        if (goal) {
            accountOptions("paymentAccount");
            if (cashAccount) byId("paymentAccount").value = cashAccount.id;
            updateGoalSource();
        } else {
            byId("paymentCaption").textContent = item.category + " · Records an expense in Transactions";
            byId("billPaymentDate").max = today;
            accountOptions("paymentAccount", true, true);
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
        auto.disabled = !due;
        byId("paymentMonthGroup").hidden = monthSelect.disabled = !due;
        if (!due) auto.checked = false;
        loanAmount.readOnly = auto.checked;
        loanAmount.setCustomValidity("");
        if (auto.checked) loanAmount.value = money(due.amount).replace("₱", "");
        byId("paymentAmountHint").textContent = due ? "Remaining installment: " + money(due.amount) + "."
            : "Manual payment. Maximum: " + money(selectedItem.balance) + ".";
    }

    function updateLoan() {
        selectedItem = choices.loans.find(loan => loan.id === loanSelect.value);
        monthSelect.replaceChildren();
        for (const installment of selectedItem.installments) {
            monthSelect.add(new Option(formatDate(installment.due), installment.id));
        }
        byId("paymentLoanBalance").value = money(selectedItem.balance);
        auto.checked = selectedItem.installments.length > 0;
        loanAmount.value = "";
        updateInstallment();
    }

    function openLoan() {
        if (!accounts.length) {
            showMessage("info", "Account required", "Add a bank or e-wallet before paying a loan.");
            return;
        }
        resetForm("loanPaymentForm");
        updateLoanDate();
        accountOptions("payInAccount");
        loanSelect.replaceChildren();
        choices.loans.forEach(function (loan) {
            const label = loan.name + " · " + loan.vendor + (loan.monthly ? " – " + money(loan.monthly) + "/month" : "");
            loanSelect.add(new Option(label, loan.id, false, loan === selectedItem));
        });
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

    function account(id) {
        const field = byId(id);
        return field.disabled || field.value === "cash" ? null : field.value;
    }

    function readTransaction(form) {
        switch (form.id) {
            case "transactionForm":
                return {
                    type: "transaction", date: getValue("transactionDate"), amount: amount("amount"),
                    accountId: accounts.find(row => row.name === getValue("sender"))?.id,
                    receiverId: accounts.find(row => row.name === getValue("receiver"))?.id,
                    purpose: getValue("purpose")
                };
            case "expensesForm":
                return {
                    type: "expenses", date: getValue("expenseDate"), amount: amount("expenseAmount"),
                    accountId: byId("expensePaymentSourceToggle").checked ? account("expenseBank") : cashAccount?.id ?? null,
                    category: getValue("expenseCategory"),
                    vendor: getValue("expenseName"), notes: getValue("expenseNotes")
                };
            case "withdrawForm":
                return {
                    type: depositToggle.checked ? "deposit" : "withdraw",
                    date: getValue("withdrawDate"), amount: amount("withdrawAmount"),
                    accountId: account("withdrawAccount"), method: getValue("withdrawMethod"),
                    location: getValue("withdrawLocation"), fee: getValue("withdrawFee") ? amount("withdrawFee") : 0
                };
            case "incomeForm":
                return {
                    type: "income", date: getValue("incomeDate"), amount: amount("incomeAmount"),
                    accountId: account("incomeAccount"), source: getValue("incomeSource"),
                    payer: getValue("incomeFrom"), notes: getValue("incomeNotes")
                };
            case "payrollForm":
                return {
                    type: "payroll", date: getValue("payrollDate"), amount: amount("payrollAmount"),
                    accountId: account("payrollBank"), cutoff: getValue("payrollCutoff")
                };
            case "loanPaymentForm":
                return {
                    type: "loans", date: getValue("loanPaymentDate"), amount: amount("loanPaymentAmount"),
                    accountId: account("payInAccount"), item: selectedItem,
                    installment: selectedItem.installments[monthSelect.selectedIndex]
                };
            case "paymentForm":
                return {
                    type: listType, date: getValue("billPaymentDate"), accountId: account("paymentAccount"),
                    item: selectedItem, amount: selectedItem.amount ??
                        amount(listType === "goals" ? "goalAmountDue" : "billPaymentAmount")
                };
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
                const cents = transactionAmount(field.value);
                if (cents === null || (field.required && cents === 0)) {
                    field.setCustomValidity("Enter a valid amount with up to two decimal places.");
                }
            }
        }
        return form.reportValidity();
    }

    async function submitTransaction(event) {
        event.preventDefault();
        const form = event.currentTarget;
        if (saving || !activeModal?.contains(form) || isMessageOpen() || !validateFields(form)) return;
        const entry = readTransaction(form);
        entry.cash = Boolean(cashAccount && entry.accountId === cashAccount.id);
        const problem = checkTransactionEntry(entry, accounts);
        const submit = form.querySelector('button[type="submit"]');
        const modal = activeModal;
        saving = true;
        modal.inert = true;
        setButtonLoading(submit, true, "Saving...");
        try {
            if (problem) {
                await showMessage("warning", "Check transaction", problem);
                return;
            }
            if (!await confirmTransactionSession(userId)) return;
            // Reuse the operation ID if the server committed but the response was lost.
            const [name, parameters] = transactionRequest(entry, operationId);
            const { error } = await db.rpc(name, parameters);
            if (error) throw error;
        } catch (error) {
            logError("SAVE TRANSACTION", error);
            const failure = getSaveProblem(error);
            await showMessage("error", failure.title, failure.message);
            return;
        } finally {
            saving = false;
            modal.inert = false;
            setButtonLoading(submit, false);
            submit.focus({ preventScroll: true });
        }

        closeModal();
        app.inert = true;
        try {
            await refreshAccounts();
            await showMessage("success", "Transaction saved", entry.type === "goals" && !entry.accountId
                ? "Cash contribution added to your goal." : "Your transaction was added to your records.");
        } catch (error) {
            logError("REFRESH ACCOUNT BALANCE", error);
            byId("totalBalance").textContent = "—";
            await showMessage("warning", "Transaction saved", "Refresh the page to see your updated balance.");
        } finally {
            app.inert = false;
            trigger.focus();
        }
    }

    for (const button of page.querySelectorAll("[data-action]")) {
        button.addEventListener("click", () => openAction(button));
    }
    for (const modal of document.querySelectorAll(".modal-overlay:not(#profileModal)")) {
        modal.querySelector(".modal-close").addEventListener("click", closeModal);
        modal.querySelector(".button-secondary")?.addEventListener("click", cancelModal);
        modal.addEventListener("click", function (event) {
            if (event.target === modal) closeModal();
        });
        const form = modal.querySelector("form");
        if (!form) continue;
        form.addEventListener("submit", submitTransaction);
        form.addEventListener("input", event => event.target.setCustomValidity(""));
        form.addEventListener("change", event => event.target.setCustomValidity(""));
    }
    await refreshAccounts();
}

document.addEventListener("DOMContentLoaded", setupAddTransaction);
