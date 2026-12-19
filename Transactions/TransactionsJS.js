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
        if (!sessionData.session) {
            window.location.replace("../Login/Login.html");
            return;
        }
        const userId = sessionData.session.user.id;
        showUserInfo(sessionData.session.user);

        // Controls and page state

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

        // --- Filter the full history before calculating totals or selecting a page ---
        function matchesDate(date) {
            const today = getTodayDate();
            switch (dateMode.value) {
                case "today":
                    return date === today;
                case "month":
                    return date.slice(0, 7) === today.slice(0, 7);
                case "year":
                    return date.slice(0, 4) === today.slice(0, 4);
                case "week": {
                    // Count back to Monday, keeping the current time of day.
                    const monday = new Date();
                    const daysSinceMonday = (monday.getDay() + 6) % 7;
                    monday.setDate(monday.getDate() - daysSinceMonday);
                    if (!date || new Date(date + "T00:00:00") < monday) return false;
                    return date <= today;
                }
                case "custom":
                    if (from.value && date < from.value) return false;
                    if (to.value && date > to.value) return false;
                    return true;
                default:
                    return true;
            }
        }

        function getFilteredTransactions() {
            const query = search.value.trim().toLowerCase();
            return records.filter(item => {
                const date = String(item.Date || "").slice(0, 10);
                const itemType = getTransactionType(item);
                const itemCategory = getTransactionCategory(item);
                const paymentSource = getTransactionPaymentSource(item, accounts);
                if (type.value !== "all" && itemType !== type.value) return false;
                if (category.value !== "all" && itemCategory !== category.value) return false;
                if (source.value === "cash" && paymentSource !== "Cash") return false;
                if (source.value === "bank" && !item.BankAccountID) return false;
                if (account.value !== "all" && item.BankAccountID !== account.value) return false;
                if (!matchesDate(date)) return false;
                if (!query) return true;

                const text = [
                    getTransactionTitle(item),
                    formatTransactionDate(item.created_at),
                    formatTransactionDate(item.Date),
                    item.ExpenseName,
                    item.Category,
                    item.Purpose,
                    item.Sender,
                    item.Reciever,
                    itemCategory,
                    paymentSource,
                    item.Notes
                ];
                return text.join(" ").toLowerCase().includes(query);
            });
        }

        // --- Totals for all matching rows ---
        function renderTotals(rows) {
            const { income, expenses, proceeds, net } = getTransactionTotals(rows);
            document.getElementById("pageTotalCount").textContent = String(rows.length);
            document.getElementById("pageIncome").textContent = formatPeso(income);
            document.getElementById("pageExpenses").textContent = formatPeso(expenses);
            document.getElementById("pageNet").textContent = formatPeso(net);
            document.getElementById("pageLoanProceeds").textContent = formatPeso(proceeds);
            document.getElementById("transactionResultSummary").textContent =
                `${rows.length} ${rows.length === 1 ? "transaction" : "transactions"}`;
        }

        // --- Only the current page goes into the table ---
        function renderPage() {
            const rows = getFilteredTransactions();
            const pageSize = Number(size.value);
            const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
            page = Math.min(page, pageCount);
            renderTotals(rows);

            const offset = (page - 1) * pageSize;
            const visibleRows = rows.slice(offset, page * pageSize);
            renderTransactionRows(
                body,
                visibleRows,
                accounts,
                rows.length
                    ? "No transactions match these filters."
                    : "No transactions have been recorded yet."
            );

            const start = rows.length ? offset + 1 : 0;
            const end = Math.min(page * pageSize, rows.length);
            document.getElementById("transactionPageStatus").textContent =
                start + "–" + end + " of " + rows.length;
            document.getElementById("transactionPageNumbers").textContent = `Page ${page} of ${pageCount}`;
            document.getElementById("transactionPrevPage").disabled = page <= 1;
            document.getElementById("transactionNextPage").disabled = page >= pageCount;
        }

        function showFirstPage() {
            page = 1;
            renderPage();
        }

        // Keep a previous filter only if the option still exists after a reload.
        function restoreChoice(select, previousValue) {
            const available = Array.from(select.options).some(option => option.value === previousValue);
            select.value = available ? previousValue : "all";
        }

        function refreshFilterChoices() {
            const selectedCategory = category.value;
            category.replaceChildren(new Option("All categories", "all"));
            [...new Set(records.map(getTransactionCategory))].sort().forEach(value => {
                category.add(new Option(value, value));
            });
            restoreChoice(category, selectedCategory);

            const selectedAccount = account.value;
            account.replaceChildren(new Option("All accounts", "all"));
            [...new Set(records.map(item => item.BankAccountID).filter(Boolean))].forEach(id => {
                if (accounts.has(id)) account.add(new Option(accounts.get(id), id));
            });
            restoreChoice(account, selectedAccount);
        }

        async function reloadTransactions() {
            const history = await loadTransactionHistory(userId);
            records = history.transactions;
            accounts = history.accounts;
            refreshFilterChoices();
            showFirstPage();
        }

        // Export all filtered rows, including those on other pages.
        function exportTransactions() {
            // Double quotes inside a CSV cell must be escaped.
            const quote = value => `"${String(value ?? "").replace(/"/g, '""')}"`;
            const rows = getFilteredTransactions();
            // Keep the first six columns in table order and export amounts as numbers.
            const columns = TRANSACTION_COLUMNS.filter(column => column.value);
            const loanTypes = { proceeds: "Loan Proceeds", registration: "Loan Registration" };
            const csvRows = [
                [...columns.map(column => column.label), "Type", "Sender", "Receiver", "Purpose"],
                ...rows.map(item => [
                    ...columns.map(column =>
                        column.label === "Amount" ? Math.abs(Number(item.Amount) || 0) : column.value(item, accounts)
                    ),
                    loanTypes[getTransactionType(item)] || getTransactionType(item),
                    item.Sender,
                    item.Reciever,
                    item.Purpose
                ])
            ];
            const csv = csvRows.map(row => row.map(quote).join(",")).join("\r\n");
            const link = document.createElement("a");
            link.href = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
            link.download = "isave-transactions.csv";
            link.click();
            URL.revokeObjectURL(link.href);
        }

        // --- Filter and navigation controls ---
        function resetFilters() {
            search.value = "";
            for (const select of [type, dateMode, category, source, account]) {
                select.value = "all";
            }
            size.value = "10";
            from.value = "";
            to.value = "";
            document.getElementById("customDateFields").hidden = true;
            document.querySelector(".account-filter").hidden = true;
            showFirstPage();
        }

        search.addEventListener("input", showFirstPage);
        for (const control of [type, dateMode, category, source, account, from, to, size]) {
            control.addEventListener("change", showFirstPage);
        }

        dateMode.addEventListener("change", () => {
            document.getElementById("customDateFields").hidden = dateMode.value !== "custom";
        });
        source.addEventListener("change", () => {
            document.querySelector(".account-filter").hidden = source.value !== "bank";
        });
        document.getElementById("resetTransactionFilters").addEventListener("click", resetFilters);
        document.getElementById("transactionPrevPage").addEventListener("click", () => {
            page--;
            renderPage();
        });
        document.getElementById("transactionNextPage").addEventListener("click", () => {
            page++;
            renderPage();
        });

        setupTransactionDetailsModal();
        document.getElementById("exportTransactions").addEventListener("click", exportTransactions);

        // --- Load now and reload after a successful save ---
        const loanPayment = setupLoanPaymentModal(userId, reloadTransactions);
        setupTransactionModal(null, userId, loanPayment.open, reloadTransactions);
        await reloadTransactions();
    } catch (error) {
        logError("TRANSACTIONS PAGE", error);
        showTableMessage(body, "Unable to load transactions. Refresh the page to try again.");
    }
}

// Start after the page elements are ready.
document.addEventListener("DOMContentLoaded", setupTransactionsPage);
