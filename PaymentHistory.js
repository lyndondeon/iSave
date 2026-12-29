// The payment record identifies the exact item and period. Only look up its
// linked transactions, never match a payment by its title or vendor.
async function loadPaymentHistory(userId, kind, record, schedules = []) {
    const sources = {
        loan: ["LoanPayments", "PaymentID,LoanID,ScheduleID,TransactionID,PaymentDate,MonthOfPayment,Amount,BankAccountID", "PaymentID", "LoanID", record.LoanID],
        bill: ["MonthlyBillPayments", "TransactionID,DueDate,PaymentDate,Amount", "TransactionID", "BillID", record.BillID],
        goal: ["GoalContributions", "ContributionID,TransactionID,DueDate,SavedDate,Amount,AccountName,PaymentSource", "ContributionID", "GoalID", record.id]
    };
    const payments = await loadUserRows(userId, ...sources[kind]);
    const ids = payments.map(payment => payment.TransactionID).filter(Boolean);
    const transactions = new Map();
    // Bound the size of each URL even for years of weekly contributions.
    for (let i = 0; i < ids.length; i += 50) {
        const { data, error } = await db.from("Transactions")
            .select("TransactionID,Transaction,Type,Category,Sender,Reciever,PaymentSource,BankAccountID,ExpenseName,LoanID,Notes")
            .eq("UserID", userId).in("TransactionID", ids.slice(i, i + 50));
        if (error) throw error;
        for (const transaction of data) transactions.set(transaction.TransactionID, transaction);
    }
    const accounts = new Map();
    if (kind === "loan" && payments.some(p => !transactions.get(p.TransactionID)?.Sender)) {
        const banks = await loadUserRows(userId, "BankAccounts", "BankAccountID,Name", "BankAccountID");
        for (const bank of banks) accounts.set(bank.BankAccountID, bank.Name);
    }
    return paymentHistoryRows(kind, record, schedules, payments, transactions, accounts);
}

function paymentHistoryRows(kind, record, schedules, payments, transactions, accounts) {
    const byId = new Map(schedules.map(schedule => [schedule.ScheduleID, schedule]));
    const totals = new Map();
    for (const payment of payments) {
        const key = payment.ScheduleID || payment.DueDate;
        totals.set(key, (totals.get(key) || 0) + toCents(payment.Amount));
    }
    const name = kind === "goal" ? record.name : record.Name;
    const loanPaidOff = kind === "loan" && loanRemainingCents(record, payments) === 0;
    return payments.map(payment => {
        const transaction = transactions.get(payment.TransactionID);
        const date = payment.PaymentDate || payment.SavedDate;
        const schedule = byId.get(payment.ScheduleID);
        const due = schedule?.DueDate || payment.MonthOfPayment || payment.DueDate;
        const month = formatTransactionDate(kind === "loan" && due ? due : date, transactionMonthFormat);
        const cents = toCents(payment.Amount);
        let complete;
        let title;
        if (kind === "loan") {
            complete = schedule ? totals.get(payment.ScheduleID) >= toCents(schedule.AmountDue)
                : loanPaidOff;
            title = getTransactionTitle({ ...transaction, LoanID: record.LoanID, Loan: record, Schedule: schedule });
        } else if (kind === "bill") {
            complete = record.Amount === null || totals.get(due) >= toCents(record.Amount);
            title = getTransactionTitle({ ...transaction, ExpenseName: transaction?.ExpenseName || name, BillPayment: payment });
        } else {
            const expected = goalEstimateCents(record, goalDueCount(record, due) - 1);
            complete = expected === null || totals.get(due) >= expected;
            // Cash and contributions saved before payment sources have no transaction.
            title = transaction ? getTransactionTitle(transaction) : "Goal Contribution · " + name;
        }
        const receipt = kind === "bill" && transaction ? { ...transaction, BillPayment: payment } : transaction;
        const source = payment.AccountName || (receipt && getTransactionPaymentSource(receipt, accounts))
            || accounts.get(payment.BankAccountID) || payment.PaymentSource || "Not recorded";
        return { name, title, date, due, month, cents, source, status: complete ? "Fully Paid" : "Partial" };
    }).sort((a, b) => b.date.localeCompare(a.date) || (b.due || "").localeCompare(a.due || ""));
}

function historyDialog(id, title, caption) {
    const dialog = document.createElement("dialog");
    dialog.id = id;
    dialog.className = "transaction-modal payment-history";
    dialog.setAttribute("aria-labelledby", id + "Title");
    dialog.innerHTML = `
        <div class="modal-header">
            <div><h2></h2><p></p></div>
            <button type="button" class="modal-close" aria-label="Close">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
            </button>
        </div>
        <div class="transaction-form"><div class="form-body"></div></div>`;
    const heading = dialog.querySelector("h2");
    heading.id = id + "Title";
    heading.textContent = title;
    dialog.querySelector("p").textContent = caption;
    dialog.querySelector("button").onclick = () => dialog.close();
    dialog.onclose = () => {
        dialog.remove();
        if (!document.querySelector(".modal-overlay:not([hidden]), dialog[open]")) {
            document.body.classList.remove("no-scroll");
        }
    };
    document.body.appendChild(dialog);
    document.body.classList.add("no-scroll");
    dialog.showModal();
    return dialog;
}

function showPaymentDetails(label, row) {
    const dialog = historyDialog("paymentDetails", "Transaction Details", row.title);
    const body = dialog.querySelector(".form-body");
    const fields = [
        ["Transaction Date", "date", row.date],
        [label + " Name", "text", row.name],
        ["Amount (₱)", "number", (row.cents / 100).toFixed(2)],
        ["Pay Using", "select", row.source],
        ["For the month of", "select", row.month],
        ["Status", "text", row.status]
    ];
    for (const [name, type, value] of fields) {
        const group = document.createElement("div");
        group.className = "form-group";
        const field = document.createElement(type === "select" ? "select" : "input");
        if (type === "select") field.add(new Option(value, value));
        else {
            field.type = type;
            if (type === "number") field.step = "0.01";
            field.value = value;
        }
        field.id = "paymentDetail" + body.childElementCount;
        field.className = "input";
        field.disabled = true;
        const heading = createTextElement("label", name);
        heading.htmlFor = field.id;
        group.append(heading, field);
        body.appendChild(group);
    }
}

async function openPaymentHistory(userId, kind, record, schedules = []) {
    const label = { loan: "Loan", bill: "Bill", goal: "Goal" }[kind];
    const title = kind === "bill" ? "Monthly Bill History" : label + " History";
    const name = kind === "goal" ? record.name : record.Name;
    const dialog = historyDialog("paymentHistory", title, name);
    const list = dialog.querySelector(".form-body");
    list.classList.add("history-list");
    list.setAttribute("aria-live", "polite");
    list.appendChild(createTextElement("p", "Loading payments…"));
    try {
        const rows = await loadPaymentHistory(userId, kind, record, schedules);
        if (!dialog.open) return;
        list.replaceChildren();
        if (!rows.length) {
            list.appendChild(createTextElement("p", "No payments recorded yet."));
            return;
        }
        dialog.querySelector(".modal-header p").textContent = name + " · " + rows.length
            + (rows.length === 1 ? " payment" : " payments");
        for (const row of rows) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "calendar-row";
            const description = createTextElement("span", "", "calendar-row-label");
            const info = [formatDate(row.date), row.source, row.status];
            if (kind === "goal") info.push("Due " + formatDate(row.due));
            description.append(createTextElement("strong", row.title), createTextElement("small", info.join(" · ")));
            button.append(description, createTextElement("strong", formatPeso(row.cents / 100)));
            button.onclick = () => showPaymentDetails(label, row);
            list.appendChild(button);
        }
    } catch (error) {
        logError("LOAD PAYMENT HISTORY", error);
        list.replaceChildren(createTextElement("p", "Unable to load payments. Close History and try again."));
    }
}
