// iSave | Transactions

// Transaction history, filters, pagination and export
async function setupTransactionsPage() {
    const body = document.getElementById("transactionPageBody");
    if (!body) return;
    setupSidebar();
    setupLogout();
    try {
        const { data: sessionData, error: sessionError } = await db.auth.getSession();
        if (sessionError) throw sessionError;
        if (!sessionData.session) { window.location.replace("../Login/Login.html"); return; }
        const userId = sessionData.session.user.id;
        showUserInfo(sessionData.session.user);
        const search = document.getElementById("transactionSearch");
        const type = document.getElementById("transactionTypeFilter");
        const dateMode = document.getElementById("transactionDateFilter");
        const category = document.getElementById("transactionCategoryFilter");
        const source = document.getElementById("transactionSourceFilter");
        const account = document.getElementById("transactionAccountFilter");
        const from = document.getElementById("transactionDateFrom");
        const to = document.getElementById("transactionDateTo");
        const size = document.getElementById("transactionPageSize");
        let records = [];
        let accounts = new Map();
        let page = 1;

        const filtered = () => records.filter(item => {
            const date = String(item.Date || "").slice(0, 10);
            const today = getTodayDate();
            const query = search.value.trim().toLowerCase();
            const itemType = getTransactionType(item);
            const itemCategory = getTransactionCategory(item);
            const paymentSource = getTransactionPaymentSource(item, accounts);
            const text = [
                getTransactionTitle(item), item.Purpose, item.Sender, item.Reciever,
                itemCategory, paymentSource, item.Notes
            ].join(" ").toLowerCase();
            if (query && !text.includes(query)) return false;
            if (type.value !== "all" && itemType !== type.value) return false;
            if (category.value !== "all" && itemCategory !== category.value) return false;
            if (source.value === "cash" && paymentSource !== "Cash") return false;
            if (source.value === "bank" && !item.BankAccountID) return false;
            if (account.value !== "all" && item.BankAccountID !== account.value) return false;
            if (dateMode.value === "today" && date !== today) return false;
            if (dateMode.value === "month" && date.slice(0, 7) !== today.slice(0, 7)) return false;
            if (dateMode.value === "year" && date.slice(0, 4) !== today.slice(0, 4)) return false;
            if (dateMode.value === "week") {
                const week = new Date();
                week.setDate(week.getDate() - ((week.getDay() + 6) % 7));
                if (!date || new Date(`${date}T00:00:00`) < week || date > today) return false;
            }
            if (dateMode.value === "custom" && ((from.value && date < from.value) || (to.value && date > to.value))) return false;
            return true;
        });

        const render = () => {
            const rows = filtered();
            const income = rows.filter(item => getTransactionType(item) === "income")
                .reduce((sum, item) => sum + (Number(item.Amount) || 0), 0);
            const expenses = rows.filter(item => getTransactionType(item) === "expenses")
                .reduce((sum, item) => sum + (Number(item.Amount) || 0), 0);
            const pages = Math.max(1, Math.ceil(rows.length / Number(size.value)));
            page = Math.min(page, pages);
            document.getElementById("pageTotalCount").textContent = String(rows.length);
            document.getElementById("pageIncome").textContent = formatPeso(income);
            document.getElementById("pageExpenses").textContent = formatPeso(expenses);
            document.getElementById("pageNet").textContent = formatPeso(income - expenses);
            document.getElementById("transactionResultSummary").textContent =
                `${rows.length} ${rows.length === 1 ? "transaction" : "transactions"}`;
            const slice = rows.slice((page - 1) * Number(size.value), page * Number(size.value));
            renderTransactionRows(
                body,
                slice,
                accounts,
                rows.length ? "No transactions match these filters." : "No transactions have been recorded yet."
            );
            const start = rows.length ? (page - 1) * Number(size.value) + 1 : 0;
            document.getElementById("transactionPageStatus").textContent =
                `${start}–${Math.min(page * Number(size.value), rows.length)} of ${rows.length}`;
            document.getElementById("transactionPageNumbers").textContent = `Page ${page} of ${pages}`;
            document.getElementById("transactionPrevPage").disabled = page <= 1;
            document.getElementById("transactionNextPage").disabled = page >= pages;
        };

        async function reloadTransactions() {
            const history = await loadTransactionHistory(userId);
            records = history.transactions;
            accounts = history.accounts;

            const selectedCategory = category.value;
            category.replaceChildren(new Option("All categories", "all"));
            [...new Set(records.map(getTransactionCategory))].sort().forEach(value => {
                category.add(new Option(value, value));
            });
            category.value = [...category.options].some(option => option.value === selectedCategory)
                ? selectedCategory : "all";

            const selectedAccount = account.value;
            account.replaceChildren(new Option("All accounts", "all"));
            [...new Set(records.map(item => item.BankAccountID).filter(Boolean))].forEach(id => {
                if (accounts.has(id)) account.add(new Option(accounts.get(id), id));
            });
            account.value = [...account.options].some(option => option.value === selectedAccount)
                ? selectedAccount : "all";
            page = 1;
            render();
        }

        const change = () => { page = 1; render(); };
        [search, type, dateMode, category, source, account, from, to, size].forEach(el => el.addEventListener(el === search ? "input" : "change", change));
        dateMode.addEventListener("change", () => { document.getElementById("customDateFields").hidden = dateMode.value !== "custom"; });
        source.addEventListener("change", () => { document.querySelector(".account-filter").hidden = source.value !== "bank"; });
        document.getElementById("resetTransactionFilters").addEventListener("click", () => { search.value = ""; [type, dateMode, category, source, account].forEach(el => el.value = "all"); size.value = "10"; from.value = ""; to.value = ""; document.getElementById("customDateFields").hidden = true; document.querySelector(".account-filter").hidden = true; change(); });
        document.getElementById("transactionPrevPage").addEventListener("click", () => { page--; render(); }); document.getElementById("transactionNextPage").addEventListener("click", () => { page++; render(); });
        setupTransactionDetailsModal();
        document.getElementById("exportTransactions").addEventListener("click", () => {
            const quote = value => `"${String(value ?? "").replace(/"/g, '""')}"`;
            const rows = filtered();
            const csvRows = [
                ["Date", "Transaction", "Category", "Type", "Payment source", "Amount", "Sender", "Receiver", "Purpose"],
                ...rows.map(item => [
                    item.Date, getTransactionTitle(item), getTransactionCategory(item),
                    getTransactionType(item), getTransactionPaymentSource(item, accounts),
                    Math.abs(Number(item.Amount) || 0), item.Sender, item.Reciever, item.Purpose
                ])
            ];
            const csv = csvRows.map(row => row.map(quote).join(",")).join("\r\n");
            const link = document.createElement("a");
            link.href = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
            link.download = "isave-transactions.csv";
            link.click();
            URL.revokeObjectURL(link.href);
        });

        const loanPayment = setupLoanPaymentModal(userId, reloadTransactions);
        setupTransactionModal(null, userId, loanPayment.open, reloadTransactions);
        await reloadTransactions();
    } catch (error) {
        logError("TRANSACTIONS PAGE", error);
        body.replaceChildren();
        const row = body.insertRow();
        const cell = row.insertCell();
        cell.colSpan = TRANSACTION_COLUMNS.length;
        cell.className = "empty-state";
        cell.textContent = "Unable to load transactions. Refresh the page to try again.";
    }
}

// Start Transactions
document.addEventListener("DOMContentLoaded", function () {
    setupTransactionsPage();
});
