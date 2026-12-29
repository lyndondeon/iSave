// Calendar, Monthly Bills and Plans and Goals share the same payment form.
const statusLabels = {
    paid: "Paid",
    today: "Due today",
    upcoming: "Upcoming",
    overdue: "Overdue",
    partial: "Partial"
};

function amountLabel(cents) {
    return cents === null ? "Variable" : formatPeso(cents / 100);
}

function scheduledPayment(item, today = getTodayDate()) {
    const remaining = item.total === null ? null : Math.max(0, item.total - item.paid);
    let status = "upcoming";
    if (remaining === 0) status = "paid";
    else if (item.closed) status = "partial";
    else if (item.key === today) status = "today";
    else if (item.key < today) status = "overdue";
    return { ...item, remaining: item.closed ? 0 : remaining, status };
}

function billDue(bill, date, payment) {
    const amount = bill.Amount ?? payment?.Amount;
    return {
        type: "bill", billId: bill.BillID, name: bill.Name, category: bill.Category,
        vendor: bill.Vendor, date, key: localDateKey(date), closed: bill.Status === "closed",
        total: amount == null ? null : toCents(amount),
        paid: payment ? toCents(payment.Amount) : 0, paymentDate: payment?.PaymentDate
    };
}

function setupPaymentDialog(userId, afterPayment, loanPayment) {
    document.body.insertAdjacentHTML("beforeend", `
        <dialog class="transaction-modal calendar-dialog" id="calendarDialog" aria-labelledby="dialogTitle">
            <div class="modal-header">
                <div>
                    <h2 id="dialogTitle"></h2>
                    <p id="dialogCaption"></p>
                </div>
                <button type="button" class="modal-close" id="closeCalendarDialog" aria-label="Close">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M18 6 6 18M6 6l12 12" />
                    </svg>
                </button>
            </div>
            <form class="transaction-form" id="calendarForm">
                <div class="form-body" id="dialogBody"></div>
                <div class="modal-actions">
                    <button type="button" class="button button-secondary" id="cancelCalendarDialog">Close</button>
                    <button type="submit" class="button button-primary" id="confirmCalendarDialog"></button>
                </div>
            </form>
        </dialog>`);
    const dialog = document.getElementById("calendarDialog");
    const dialogBody = document.getElementById("dialogBody");
    const form = document.getElementById("calendarForm");
    const confirmButton = document.getElementById("confirmCalendarDialog");
    const cancelButton = document.getElementById("cancelCalendarDialog");
    const closeButton = document.getElementById("closeCalendarDialog");
    let saving = false;

    function openDialog(title, caption, action, onConfirm) {
        document.getElementById("dialogTitle").textContent = title;
        document.getElementById("dialogCaption").textContent = caption;
        confirmButton.hidden = !action;
        confirmButton.disabled = false;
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

    function addField(id, label, control) {
        const group = document.createElement("div");
        group.className = "form-group";
        const heading = createTextElement("label", label);
        heading.htmlFor = id;
        control.id = id;
        control.className = "input";
        group.append(heading, control);
        dialogBody.appendChild(group);
        return group;
    }

    function openPayment(item, accounts) {
        dialogBody.replaceChildren();
        const paid = item.status === "paid";
        const details = {
            ...(item.type === "goal" ? { Category: item.category } : { Vendor: item.vendor }),
            "Due date": formatDate(item.key),
            Status: item.paid && !paid ? "Partial" : statusLabels[item.status],
            Amount: amountLabel(item.total)
        };
        if (item.paymentDate) details[item.type === "goal" ? "Saved on" : "Paid on"] = formatDate(item.paymentDate);
        if (item.paymentSource) details["Payment source"] = item.paymentSource;
        if (item.accountName) details["Account"] = item.accountName;
        if (item.paid && (!paid || item.paid !== item.total)) {
            details.Paid = amountLabel(item.paid);
            if (item.remaining) details.Remaining = amountLabel(item.remaining);
        }
        for (const [label, value] of Object.entries(details)) {
            const row = document.createElement("div");
            row.className = "calendar-detail";
            if (label === "Amount" && item.type === "goal" && item.total === null) {
                row.innerHTML = `<label for="goalAmountDue">Amount (₱)</label>
                    <input class="input" id="goalAmountDue" type="number" min="0.01" max="999999999999.99"
                           step="0.01" inputmode="decimal" required>`;
            } else {
                row.append(createTextElement("span", label), createTextElement("strong", value));
            }
            dialogBody.appendChild(row);
        }
        if (paid || item.closed) {
            openDialog(item.name, item.category);
        } else if (item.paid && item.type !== "loan") {
            // A second payment on the same due date is rejected by the current RPC.
            openDialog(item.name, "A partial payment was recorded. Another payment for this date is unavailable.");
        } else if (item.type === "goal") {
            addContributionFields(item, accounts);
        } else if (item.type === "loan") {
            openDialog(item.name, item.category, "Pay Loan", () => {
                dialog.close();
                loanPayment.open(item.loanId, item.scheduleId);
            });
        } else {
            addBillPaymentFields(item, accounts);
        }
    }

    function addContributionFields(item, accounts) {
        const cash = accounts.find(isCashAccount);
        const amount = form.querySelector("#goalAmountDue");
        const row = document.createElement("div");
        row.className = "expense-toggle-row goal-payment-source";
        const label = createTextElement("label", "", "toggle");
        const useBank = document.createElement("input");
        useBank.type = "checkbox";
        useBank.id = "goalPaymentSourceToggle";
        label.append(useBank, createTextElement("span", "", "toggle-track"), "Payment Source");
        const state = createTextElement("span", "Cash", "field-hint");
        state.setAttribute("aria-live", "polite");
        row.append(label, state);
        if (!cash) dialogBody.appendChild(row);

        const account = document.createElement("select");
        account.add(new Option(accounts.length ? "Select an account" : "No registered accounts", ""));
        for (const bank of accounts) {
            account.add(new Option(bank.Name + " (" + formatPeso(bank.Balance) + ")", bank.BankAccountID));
        }
        if (cash) {
            useBank.checked = true;
            account.value = cash.BankAccountID;
        }
        const bankGroup = addField("goalBankAccount", cash ? "Payment source" : "Select Bank / E-Wallet", account);
        const errorText = createTextElement("p", "", "calendar-payment-error");
        errorText.setAttribute("role", "alert");
        dialogBody.appendChild(errorText);

        function updateSource() {
            const bank = useBank.checked;
            state.textContent = bank ? "Bank / E-Wallet" : "Cash";
            account.required = bank;
            account.disabled = !bank || !accounts.length;
            bankGroup.hidden = !bank;
            if (!bank) account.value = "";
            const unavailable = bank && !accounts.length;
            confirmButton.disabled = unavailable;
            errorText.textContent = unavailable ? "Register a bank or e-wallet first, or switch to Cash." : "";
            document.getElementById("dialogCaption").textContent = bank
                ? "The amount will be deducted from your selected account."
                : "Cash adds to your goal without changing your account balance.";
        }
        useBank.addEventListener("change", updateSource);
        account.addEventListener("change", () => { errorText.textContent = ""; });
        amount?.addEventListener("input", () => { if (!confirmButton.disabled) errorText.textContent = ""; });
        openDialog(item.name, "", "Save contribution", async () => {
            if (saving || !form.reportValidity()) return;
            const bank = useBank.checked;
            const payment = {
                p_goal_id: item.goalId,
                p_due_date: item.key,
                p_amount: item.total === null ? amount.valueAsNumber : item.total / 100,
                p_payment_source: !bank || account.value === cash?.BankAccountID ? "Cash" : "Bank / E-Wallet",
                p_bank_account_id: bank ? account.value : null
            };
            if (bank && !payment.p_bank_account_id) return;
            saving = true;
            if (amount) amount.disabled = true;
            useBank.disabled = account.disabled = true;
            cancelButton.disabled = closeButton.disabled = true;
            setButtonLoading(confirmButton, true, "Saving...");
            try {
                const auth = await db.auth.getUser();
                if (auth.data.user?.id !== userId) throw new Error("Session changed. Sign in again.");
                const { error } = await db.rpc("record_goal_contribution", payment);
                if (error) throw error;
                dialog.close();
                await afterPayment();
            } catch (error) {
                errorText.textContent = error.code === "23505" ? "Already saved for this date. Refresh the page." : error.message;
                errorText.scrollIntoView({ block: "nearest" });
            } finally {
                saving = false;
                if (amount) amount.disabled = false;
                useBank.disabled = false;
                account.disabled = !bank || !accounts.length;
                cancelButton.disabled = closeButton.disabled = false;
                setButtonLoading(confirmButton, false);
            }
        });
        updateSource();
    }

    function addBillPaymentFields(item, accounts) {
        const date = document.createElement("input");
        date.type = "date";
        date.max = getTodayDate();
        date.value = date.max;
        date.required = true;
        addField("billPaymentDate", "Payment date", date);

        const source = document.createElement("select");
        source.required = true;
        source.add(new Option("Select payment source", ""));
        if (!accounts.some(isCashAccount)) source.add(new Option("Cash", "cash"));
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
            if (saving || !form.reportValidity()) return;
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
                if (error || data.user?.id !== userId) throw new Error("Your session changed. Sign in again.");
                const result = await db.rpc("record_monthly_bill_payment", payment);
                if (result.error) throw result.error;
                dialog.close();
                await afterPayment();
                await showMessage("success", "Bill paid", "Your payment was saved in Transactions.");
            } catch (error) {
                if (error.code === "23505") {
                    dialog.close();
                    await afterPayment();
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

    closeButton.addEventListener("click", () => dialog.close());
    cancelButton.addEventListener("click", () => dialog.close());
    dialog.addEventListener("cancel", event => {
        if (saving) event.preventDefault();
    });
    dialog.addEventListener("close", function () {
        if (!document.querySelector(".modal-overlay:not([hidden]), dialog[open]")) {
            document.body.classList.remove("no-scroll");
        }
    });
    dialog.addEventListener("click", function (event) {
        if (saving || event.target !== dialog) return;
        const bounds = dialog.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
    });

    // Load current balances on demand on pages without a calendar.
    async function openFromView(item, button) {
        if (button.disabled) return;
        const parent = button.closest(".modal-overlay");
        const open = button.onclick;
        button.disabled = true;
        try {
            const accounts = await loadUserRows(userId, "BankAccounts", "BankAccountID,Name,Vendor,Balance", "BankAccountID");
            if (!parent.hidden && button.onclick === open) {
                openPayment(scheduledPayment(item), accounts.sort((a, b) => a.Name.localeCompare(b.Name)));
            }
        } catch (error) {
            if (!parent.hidden && button.onclick === open) {
                await showMessage("error", "Payment unavailable", "Unable to load your accounts. Please try again.");
            }
        } finally {
            if (button.onclick === open) button.disabled = false;
        }
    }

    return { dialog, dialogBody, openDialog, openPayment, openFromView };
}
