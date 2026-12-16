// iSave | Shared scripts for all pages

// =====================================================
// 1. SUPABASE SETUP
// =====================================================
// The "publishable" key is safe to show in the browser.
// Your data is protected by RLS (Row Level Security)
// in the Supabase dashboard.

const SUPABASE_URL = "https://yvmaiuaitwyhkhsxvari.supabase.co";
const SUPABASE_KEY = "sb_publishable_O1BFpAxcpbB_Clh3ragvKQ_Az6Jvviy";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);


// =====================================================
// 2. MESSAGE BOX (replaces alert)
// =====================================================
// How to use:
//
//   await showMessage("error", "Title here", "Message here");
//
// Types: "success", "error", "warning", "info"
//
// Because of "await", the code waits until the user
// clicks OK before it continues.
// The message box styles are added by this script,
// so you don't need to change your HTML or CSS.

const MESSAGE_ICONS = {
    success: "✓",
    error: "✕",
    warning: "!",
    info: "i"
};

// Adds the message box CSS to the page (only once)
function addMessageBoxStyles() {

    if (document.getElementById("messageBoxStyles")) return;

    const style = document.createElement("style");
    style.id = "messageBoxStyles";

    style.textContent = `
        .message-overlay {
            --mb-surface: #ffffff;
            --mb-text: #1f2937;
            --mb-muted: #4b5563;
            --mb-backdrop: rgba(15, 23, 42, 0.55);
            --mb-success: #15803d;
            --mb-error: #b91c1c;
            --mb-warning: #b45309;
            --mb-info: #1d4ed8;

            position: fixed;
            inset: 0;
            z-index: 9999;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
            background: var(--mb-backdrop);
            font-family: inherit;
            animation: mb-fade 0.15s ease-out;
        }

        @media (prefers-color-scheme: dark) {
            .message-overlay {
                color-scheme: dark;
                --mb-surface: #1f2937;
                --mb-text: #f3f4f6;
                --mb-muted: #d1d5db;
                --mb-backdrop: rgba(0, 0, 0, 0.65);
                --mb-success: #4ade80;
                --mb-error: #f87171;
                --mb-warning: #fbbf24;
                --mb-info: #60a5fa;
            }
        }

        .message-box {
            --mb-accent: var(--mb-info);

            width: 100%;
            max-width: 380px;
            padding: 28px 24px 22px;
            border-top: 5px solid var(--mb-accent);
            border-radius: 14px;
            background: var(--mb-surface);
            color: var(--mb-text);
            text-align: center;
            box-shadow: 0 20px 50px rgba(0, 0, 0, 0.3);
            animation: mb-pop 0.18s ease-out;
        }

        .message-success { --mb-accent: var(--mb-success); }
        .message-error   { --mb-accent: var(--mb-error); }
        .message-warning { --mb-accent: var(--mb-warning); }
        .message-info    { --mb-accent: var(--mb-info); }

        .message-icon {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 52px;
            height: 52px;
            margin: 0 auto 14px;
            border: 3px solid var(--mb-accent);
            border-radius: 50%;
            color: var(--mb-accent);
            font-size: 26px;
            font-weight: 700;
        }

        .message-title {
            margin: 0 0 8px;
            font-size: 20px;
        }

        .message-text {
            margin: 0 0 22px;
            color: var(--mb-muted);
            line-height: 1.5;
            white-space: pre-line;
        }

        .message-ok {
            width: 100%;
            padding: 12px;
            border: none;
            border-radius: 8px;
            background: var(--mb-accent);
            color: var(--mb-surface);
            font: inherit;
            font-size: 16px;
            font-weight: 600;
            cursor: pointer;
        }

        .message-ok:hover {
            filter: brightness(1.1);
        }

        .message-ok:focus-visible {
            outline: 3px solid var(--mb-accent);
            outline-offset: 3px;
        }

        @keyframes mb-fade {
            from { opacity: 0; }
        }

        @keyframes mb-pop {
            from { opacity: 0; transform: scale(0.95); }
        }

        @media (prefers-reduced-motion: reduce) {
            .message-overlay,
            .message-box {
                animation: none;
            }
        }
    `;

    document.head.appendChild(style);

}

// Shows the message box
function showMessage(type, title, message) {

    addMessageBoxStyles();

    return new Promise(function (resolve) {

        // Build the dark background (overlay) and the box
        const overlay = document.createElement("div");
        overlay.className = "message-overlay";

        overlay.innerHTML = `
            <div class="message-box message-${type}"
                 role="alertdialog"
                 aria-modal="true"
                 aria-labelledby="messageTitle"
                 aria-describedby="messageText">
                <div class="message-icon" aria-hidden="true">${MESSAGE_ICONS[type]}</div>
                <h2 class="message-title" id="messageTitle"></h2>
                <p class="message-text" id="messageText"></p>
                <button type="button" class="message-ok">OK</button>
            </div>
        `;

        // textContent is safe: the text is never read as HTML
        overlay.querySelector(".message-title").textContent = title;
        overlay.querySelector(".message-text").textContent = message;

        const okButton = overlay.querySelector(".message-ok");

        function closeMessage() {
            document.removeEventListener("keydown", closeOnEscape);
            overlay.remove();
            resolve();
        }

        function closeOnEscape(event) {
            if (event.key === "Escape") closeMessage();
        }

        okButton.addEventListener("click", closeMessage);
        document.addEventListener("keydown", closeOnEscape);

        // Clicking the dark background also closes it
        overlay.addEventListener("click", function (event) {
            if (event.target === overlay) closeMessage();
        });

        document.body.appendChild(overlay);
        okButton.focus();

    });

}

// True while a message box is on screen
function isMessageOpen() {
    return document.querySelector(".message-overlay") !== null;
}


// =====================================================
// 3. HELPER FUNCTIONS
// =====================================================

// Prints full error details in the Console (F12)
function logError(context, error) {

    console.group(`ERROR: ${context}`);
    console.error("Message:", error?.message);
    console.error("Code:", error?.code);
    console.error("Status:", error?.status);
    console.error("Full error:", error);
    console.groupEnd();

}

// Gets an input's value without extra spaces
function getValue(inputId) {
    return document.getElementById(inputId).value.trim();
}

// Puts the cursor in an input
function focusField(inputId) {

    const input = document.getElementById(inputId);

    if (input) input.focus();

}

// Shows a problem, then puts the cursor in the field that caused it
// problem = { fieldId, title, message }
async function showFormProblem(problem, type = "error") {

    await showMessage(type, problem.title, problem.message);

    if (problem.fieldId) focusField(problem.fieldId);

}

// Turns a button's loading state on or off
// (it remembers the button's original content, so the HTML
//  of the button never has to be repeated in this file)
function setButtonLoading(button, isLoading, loadingText) {

    if (isLoading) {

        button.dataset.originalHtml = button.innerHTML;
        button.textContent = loadingText;
        button.disabled = true;

    } else {

        button.innerHTML = button.dataset.originalHtml;
        button.disabled = false;

    }

}

// Show / hide password button
function setupPasswordToggle(inputId, buttonId) {

    const input = document.getElementById(inputId);
    const button = document.getElementById(buttonId);

    if (!input || !button) return;

    // Keep the same letter case as the HTML ("Show" or "SHOW")
    const originalText = button.textContent.trim();
    const isUpperCase = originalText === originalText.toUpperCase();

    button.addEventListener("click", function () {

        const isHidden = input.type === "password";
        const newText = isHidden ? "Hide" : "Show";

        input.type = isHidden ? "text" : "password";
        button.textContent = isUpperCase ? newText.toUpperCase() : newText;
        button.setAttribute("aria-label", `${newText} password`);

    });

}

// Friendly message for "no internet" and "too many attempts" errors.
// Returns null if the error is something else.
function getCommonProblem(error) {

    const code = error?.code ?? "";
    const message = (error?.message ?? "").toLowerCase();

    if (error?.status === 429 || code.includes("rate_limit")) {

        return {
            fieldId: null,
            title: "Too many attempts",
            message: "Wait a few minutes, then try again."
        };

    }

    if (message.includes("failed to fetch")) {

        return {
            fieldId: null,
            title: "No connection",
            message: "Check your internet connection, then try again."
        };

    }

    return null;

}

// Shared transaction table, formatting, navigation and modals

// -----------------------------------------------------
// 6A. Table columns
// -----------------------------------------------------
// key       = column name in the Supabase "Transactions" table
// label     = column name shown to the user (also used on phones)
// className = CSS class for the cell (see UniversalCSS.css)
// format    = (optional) changes how the value looks

const TRANSACTION_COLUMNS = [
    { key: "Date", label: "Date", className: "cell-date", format: formatDate },
    { key: "Transaction", label: "Transaction Name", className: "cell-transaction" },
    { key: "Category", label: "Category", className: "cell-category" },
    { key: "PaymentSource", label: "Payment", className: "cell-source" },
    { key: "Amount", label: "Amount", className: "cell-amount" },
    { key: "Action", label: "Action", className: "cell-action" }
];

const DASHBOARD_TRANSACTION_LIMIT = 5;
const TRANSACTION_FETCH_PAGE_SIZE = 500;

// -----------------------------------------------------
// 6B. Formatting helpers
// -----------------------------------------------------

// 1500 -> "₱1,500.00"
function formatPeso(value) {

    if (value === null || value === "" || isNaN(Number(value))) return "";

    return new Intl.NumberFormat("en-PH", {
        style: "currency",
        currency: "PHP"
    }).format(Number(value));

}

// "2026-11-20" -> "Nov 20, 2026"
function formatDate(value) {

    if (!value) return "";

    // Adding "T00:00:00" reads the date in local time (not UTC)
    const date = new Date(`${value}T00:00:00`);

    if (isNaN(date)) return value;

    return new Intl.DateTimeFormat("en-PH", {
        month: "short",
        day: "numeric",
        year: "numeric"
    }).format(date);

}

function getTransactionType(transaction) {
    const type = String(transaction.Type || "").toLowerCase();
    if (type === "income" || type === "expenses" || type === "transfer") return type;
    const name = String(transaction.Transaction || "").toLowerCase();
    if (name === "bank transfer") return "transfer";
    if (name === "expenses" || name === "loan" || name.startsWith("pay loan:") || name.startsWith("add loan:")) return "expenses";
    return "income";
}

function isLoanTransaction(transaction) {
    const name = String(transaction.Transaction || "");
    const purpose = String(transaction.Purpose || "");
    const category = String(transaction.Category || "").toLowerCase();
    return Boolean(transaction.LoanID)
        || /^(add loan|pay loan):/i.test(name)
        || /^loan payment:/i.test(purpose)
        || category === "add loan"
        || category === "pay loan"
        || name.toLowerCase() === "loan";
}

function getTransactionTitle(transaction) {
    const name = String(transaction.Transaction || "");
    const type = getTransactionType(transaction);
    if (type === "transfer") {
        const sender = String(transaction.Sender || "");
        const receiver = String(transaction.Reciever || "");
        if (sender || receiver) return `${sender} → ${receiver}`;
    }
    if (isLoanTransaction(transaction)) {
        const expenseName = String(transaction.ExpenseName || "").trim();
        const transactionLoanName = name.match(/^(?:add loan|pay loan):\s*(.+)$/i);
        const purposeLoanName = String(transaction.Purpose || "").match(/^loan payment:\s*(.+)$/i);
        const transactionName = name.toLowerCase() === "loan" || name.toLowerCase() === "expenses" ? "" : name;
        const loanName = expenseName || (transactionLoanName && transactionLoanName[1].trim())
            || (purposeLoanName && purposeLoanName[1].trim()) || transactionName;
        return loanName || "Loan";
    }
    if (type === "expenses") return transaction.Category || transaction.ExpenseName || name;
    if (transaction.Type) return name;
    return name || transaction.Purpose || "Transaction";
}

function getTransactionCategory(transaction) {
    const type = getTransactionType(transaction);
    if (isLoanTransaction(transaction)) return "Loan";
    if (type === "transfer") return "Bank Transfer";
    if (type === "expenses") return "Daily Expenses";
    if (transaction.Category) return transaction.Category;
    return transaction.Transaction === "Daily Allowance" ? "Daily Allowance" : "Payroll";
}

function getTransactionPaymentSource(transaction, accounts) {
    if (isLoanTransaction(transaction)) return transaction.Reciever || "—";
    if (getTransactionType(transaction) === "transfer") return transaction.Sender || "—";
    if (transaction.BankAccountID && accounts.has(transaction.BankAccountID)) {
        return accounts.get(transaction.BankAccountID);
    }
    return transaction.PaymentSource || "Cash";
}

function formatTransactionAmount(transaction) {
    const type = getTransactionType(transaction);
    const indicator = type === "income" ? "+" : type === "expenses" ? "-" : "";
    return `${indicator}${formatPeso(Math.abs(Number(transaction.Amount) || 0))}`;
}

function showTransactionDetails(transaction, accounts) {
    const modal = document.getElementById("transactionDetailsModal");
    const target = document.getElementById("transactionDetailsBody");
    if (!modal || !target) return;

    target.replaceChildren();
    const details = {
        Date: formatDate(transaction.Date),
        "Transaction Name": getTransactionTitle(transaction),
        Category: getTransactionCategory(transaction),
        Type: getTransactionType(transaction) === "income" ? "Income"
            : getTransactionType(transaction) === "expenses" ? "Expenses" : "Transfer",
        Payment: getTransactionPaymentSource(transaction, accounts),
        Amount: formatTransactionAmount(transaction),
        Sender: transaction.Sender,
        Receiver: transaction.Reciever,
        Purpose: transaction.Purpose,
        Notes: transaction.Notes
    };
    Object.entries(details).forEach(([label, value]) => {
        if (!value) return;
        const detailRow = document.createElement("div");
        detailRow.className = "transaction-detail-row";
        const heading = document.createElement("strong");
        const content = document.createElement("span");
        heading.textContent = label;
        content.textContent = String(value);
        detailRow.append(heading, content);
        target.appendChild(detailRow);
    });
    modal.hidden = false;
    document.body.classList.add("no-scroll");
}

function createTransactionActionButton(transaction, accounts) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "transaction-view-button";
    button.textContent = "View details";
    button.addEventListener("click", () => showTransactionDetails(transaction, accounts));
    return button;
}

function setupTransactionDetailsModal() {
    ["closeTransactionDetails", "dismissTransactionDetails"].forEach(id => {
        const button = document.getElementById(id);
        if (button) button.addEventListener("click", () => {
            document.getElementById("transactionDetailsModal").hidden = true;
            document.body.classList.remove("no-scroll");
        });
    });
}

// Today's date as "YYYY-MM-DD" in local time
// (toISOString() uses UTC, which can be a day behind in the Philippines)
function getTodayDate() {

    const today = new Date();

    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;

}

function createOperationId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    return Array.from(bytes, (value, index) => {
        const hex = value.toString(16).padStart(2, "0");
        return [4, 6, 8, 10].includes(index) ? `-${hex}` : hex;
    }).join("");
}

// -----------------------------------------------------
// 6C. Load transactions into the table
// -----------------------------------------------------

// Shows one row with a message, like "No transactions yet."
function showTableMessage(tableBody, text) {

    tableBody.innerHTML = `
        <tr>
            <td colspan="${TRANSACTION_COLUMNS.length}" class="empty-state">${text}</td>
        </tr>
    `;

}

function renderTransactionRows(tableBody, transactions, accounts, emptyMessage) {
    tableBody.replaceChildren();

    if (transactions.length === 0) {
        const row = tableBody.insertRow();
        const cell = row.insertCell();
        cell.colSpan = TRANSACTION_COLUMNS.length;
        cell.className = "empty-state";
        cell.textContent = emptyMessage;
        return;
    }

    transactions.forEach(transaction => {
        const row = tableBody.insertRow();
        const values = [
            formatDate(transaction.Date),
            getTransactionTitle(transaction),
            getTransactionCategory(transaction),
            getTransactionPaymentSource(transaction, accounts),
            formatTransactionAmount(transaction)
        ];

        values.forEach((value, index) => {
            const cell = row.insertCell();
            cell.className = TRANSACTION_COLUMNS[index].className;
            cell.dataset.label = TRANSACTION_COLUMNS[index].label;
            cell.textContent = value;
            if (index === 4) cell.classList.add(`transaction-${getTransactionType(transaction)}`);
        });

        const actionCell = row.insertCell();
        actionCell.className = TRANSACTION_COLUMNS[5].className;
        actionCell.dataset.label = TRANSACTION_COLUMNS[5].label;
        actionCell.appendChild(createTransactionActionButton(transaction, accounts));
    });
}

// Updates "Total records" and the text under "Recent transactions"
function updateRecordCount(count) {

    const totalRecords = document.getElementById("totalRecords");
    const recordSummary = document.getElementById("recordSummary");

    if (totalRecords) totalRecords.textContent = count;

    if (recordSummary) {
        recordSummary.textContent =
            count === 1 ? "1 transaction recorded" : `${count} transactions recorded`;
    }

}

async function loadTransactionHistory(userId) {
    const fetchPage = offset => db.from("Transactions").select("*")
        .eq("UserID", userId)
        .order("Date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("TransactionID", { ascending: false })
        .range(offset, offset + TRANSACTION_FETCH_PAGE_SIZE - 1);
    const [transactionResult, accountResult] = await Promise.all([
        fetchPage(0),
        db.from("BankAccounts").select("BankAccountID,Name").eq("UserID", userId)
    ]);
    if (transactionResult.error) throw transactionResult.error;
    if (accountResult.error) throw accountResult.error;

    const transactions = transactionResult.data || [];
    let batchSize = transactions.length;
    while (batchSize === TRANSACTION_FETCH_PAGE_SIZE) {
        const { data, error } = await fetchPage(transactions.length);
        if (error) throw error;
        const batch = data || [];
        transactions.push(...batch);
        batchSize = batch.length;
    }

    return {
        transactions,
        accounts: new Map((accountResult.data || []).map(account => [account.BankAccountID, account.Name]))
    };
}

// userId = the logged-in user's id (only their own records are shown)
async function loadTransactions(tableBody, userId) {

    const { transactions: data, accounts } = await loadTransactionHistory(userId);

    updateRecordCount(data.length);
    const income = data.reduce(function (total, transaction) {
        return total + (getTransactionType(transaction) === "income"
            ? Number(transaction.Amount) || 0
            : 0);
    }, 0);
    const expenses = data.reduce(function (total, transaction) {
        return total + (getTransactionType(transaction) === "expenses"
            ? Number(transaction.Amount) || 0
            : 0);
    }, 0);
    const totalIncome = document.getElementById("totalIncome");
    const totalExpenses = document.getElementById("totalExpenses");
    const totalNetCashFlow = document.getElementById("totalNetCashFlow");
    if (totalIncome) totalIncome.textContent = formatPeso(income);
    if (totalExpenses) totalExpenses.textContent = formatPeso(expenses);
    if (totalNetCashFlow) totalNetCashFlow.textContent = formatPeso(income - expenses);

    renderTransactionRows(
        tableBody,
        data.slice(0, DASHBOARD_TRANSACTION_LIMIT),
        accounts,
        "No transactions yet. Click \"Add transaction\" to record your first one."
    );

}

async function loadDashboardBalance(userId) {
    const totalBalance = document.getElementById("totalBalance");
    if (!totalBalance) return;

    const { data: accounts, error } = await db.from("BankAccounts")
        .select("Balance").eq("UserID", userId);
    if (error) throw error;

    const balance = accounts.reduce(function (sum, account) {
        return sum + (Number(account.Balance) || 0);
    }, 0);
    totalBalance.textContent = formatPeso(balance);
}

// -----------------------------------------------------
// 6D. User info (welcome message, avatar, today's date)
// -----------------------------------------------------

function showUserInfo(user) {

    const welcomeTitle = document.getElementById("welcomeTitle");
    const userAvatar = document.getElementById("userAvatar");
    const todayLabel = document.getElementById("todayLabel");

    // Saved during sign up (see section 4D, STEP 4)
    const firstName = user.user_metadata?.firstName;

    if (welcomeTitle && firstName) {
        welcomeTitle.textContent = `Welcome back, ${firstName}!`;
    }

    if (userAvatar) {
        userAvatar.textContent = (firstName || user.email || "U").charAt(0).toUpperCase();
    }

    if (todayLabel) {
        todayLabel.textContent = new Intl.DateTimeFormat("en-PH", {
            weekday: "long",
            month: "long",
            day: "numeric"
        }).format(new Date());
    }

}

// -----------------------------------------------------
// 6E. Sidebar (slide-in menu on tablets and phones)
// -----------------------------------------------------

function setupSidebar() {

    const sidebar = document.getElementById("sidebar");
    const openButton = document.getElementById("openSidebar");
    const closeButton = document.getElementById("closeSidebar");
    const backdrop = document.getElementById("sidebarBackdrop");

    if (!sidebar || !openButton || !closeButton || !backdrop) return;

    // Must match the 960px breakpoint in UniversalResponsive.css
    const desktopScreen = window.matchMedia("(min-width: 961px)");

    function openSidebar() {
        sidebar.classList.add("open");
        backdrop.classList.add("visible");
        document.body.classList.add("no-scroll");
        openButton.setAttribute("aria-expanded", "true");
        closeButton.focus();
    }

    function closeSidebar() {
        sidebar.classList.remove("open");
        backdrop.classList.remove("visible");
        document.body.classList.remove("no-scroll");
        openButton.setAttribute("aria-expanded", "false");
    }

    openButton.addEventListener("click", openSidebar);
    backdrop.addEventListener("click", closeSidebar);

    closeButton.addEventListener("click", function () {
        closeSidebar();
        openButton.focus();
    });

    // Close the menu after picking a link
    sidebar.querySelectorAll(".nav-link").forEach(function (link) {
        link.addEventListener("click", closeSidebar);
    });

    // Escape key closes the menu
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && sidebar.classList.contains("open") && !isMessageOpen()) {
            closeSidebar();
            openButton.focus();
        }
    });

    // Reset the menu when the screen becomes desktop size
    desktopScreen.addEventListener("change", function (event) {
        if (event.matches) closeSidebar();
    });

}

// -----------------------------------------------------
// 6F. Log out
// -----------------------------------------------------

function setupLogout() {

    const logoutButton = document.getElementById("logoutButton");

    if (!logoutButton) return;

    logoutButton.addEventListener("click", async function () {

        const { error } = await db.auth.signOut();

        if (error) {
            logError("LOGOUT", error);
            await showMessage("error", "Log out failed", "Refresh the page, then try again.");
            return;
        }

        window.location.replace("../Login/Login.html");

    });

}

// -----------------------------------------------------
// 6G. Add transaction modal
// -----------------------------------------------------

// Checks the transaction form.
// Returns { fieldId, title, message } or null.
function validateTransaction(transaction) {

    const requiredFields = [
        { fieldId: "transactionDate", value: transaction.date,     name: "date" },
        { fieldId: "sender",          value: transaction.sender,   name: "sender" },
        { fieldId: "receiver",        value: transaction.receiver, name: "receiver" },
        { fieldId: "amount",          value: transaction.amount,   name: "amount" },
        { fieldId: "transactionType", value: transaction.type,     name: "transaction type" },
        { fieldId: "purpose",         value: transaction.purpose,  name: "purpose" }
    ];

    for (const field of requiredFields) {

        if (!field.value) {

            return {
                fieldId: field.fieldId,
                title: "Missing information",
                message: `Please enter the ${field.name}.`
            };

        }

    }

    if (Number(transaction.amount) <= 0) {

        return {
            fieldId: "amount",
            title: "Invalid amount",
            message: "Enter an amount greater than ₱0.00."
        };

    }

    if (transaction.sender === transaction.receiver) {
        return {
            fieldId: "receiver",
            title: "Choose another account",
            message: "The source and destination accounts must be different."
        };
    }

    return null;

}

// Turns a database error into a clear message
function getSaveProblem(error) {

    // 42501 = blocked by Row Level Security
    if (error?.code === "42501") {

        return {
            fieldId: null,
            title: "Not allowed to save",
            message: "Your account cannot record transactions yet. Apply the transaction migrations and check the Supabase RPC permissions."
        };

    }

    return getCommonProblem(error) ?? {
        fieldId: null,
        title: "Transaction not saved",
        message: error?.message || "Something went wrong. Try again."
    };

}

function setupTransactionModal(tableBody, userId, openLoanPayment, afterSave) {

    const modal = document.getElementById("transactionModal");
    const form = document.getElementById("transactionForm");
    const openButton = document.getElementById("addTransactionBtn");
    const closeButton = document.getElementById("closeTransactionModal");
    const cancelButton = document.getElementById("cancelTransaction");
    const saveButton = document.getElementById("saveTransactionBtn");
    const dateInput = document.getElementById("transactionDate");
    const todayToggle = document.getElementById("todayDateToggle");
    const dateHint = document.getElementById("dateHint");
    const typeModal = document.getElementById("transactionTypeModal");
    const typeForm = document.getElementById("transactionTypeForm");
    const typeChoice = document.getElementById("transactionTypeChoice");
    const transactionType = document.getElementById("transactionType");
    const senderSelect = document.getElementById("sender");
    const receiverSelect = document.getElementById("receiver");
    const payrollModal = document.getElementById("payrollModal");
    const payrollForm = document.getElementById("payrollForm");
    const payrollBank = document.getElementById("payrollBank");
    const payrollAmount = document.getElementById("payrollAmount");
    const payrollSaveButton = document.getElementById("savePayroll");
    const expensesModal = document.getElementById("expensesModal");
    const expensesForm = document.getElementById("expensesForm");
    const expenseAmount = document.getElementById("expenseAmount");
    const expenseDate = document.getElementById("expenseDate");
    const dailyExpensesToggle = document.getElementById("dailyExpensesToggle");
    const expenseCategory = document.getElementById("expenseCategory");
    const expenseCategoryDefinition = document.getElementById("expenseCategoryDefinition");
    const expenseName = document.getElementById("expenseName");
    const expensePaymentSourceToggle = document.getElementById("expensePaymentSourceToggle");
    const expenseBankGroup = document.getElementById("expenseBankGroup");
    const expenseBank = document.getElementById("expenseBank");
    const expenseNotes = document.getElementById("expenseNotes");
    const expenseSaveButton = document.getElementById("saveExpenses");

    if (!modal || !form || !openButton || !closeButton || !cancelButton || !saveButton || !dateInput || !todayToggle || !dateHint
        || !typeModal || !typeForm || !typeChoice || !transactionType || !senderSelect || !receiverSelect
        || !payrollModal || !payrollForm || !payrollBank || !payrollAmount || !payrollSaveButton
        || !expensesModal || !expensesForm || !expenseAmount || !expenseDate || !dailyExpensesToggle
        || !expenseCategory || !expenseCategoryDefinition || !expenseName || !expensePaymentSourceToggle
        || !expenseBankGroup || !expenseBank || !expenseNotes || !expenseSaveButton
        || typeof openLoanPayment !== "function") return;

    let transferAccounts = [];
    let payrollAccounts = [];
    let expenseAccounts = [];
    let transferOperationId = "";
    let payrollOperationId = "";
    let expenseOperationId = "";

    async function refreshAfterSave() {
        if (typeof afterSave === "function") return afterSave();
        const refreshes = [loadTransactions(tableBody, userId)];
        if (document.getElementById("totalBalance")) refreshes.push(loadDashboardBalance(userId));
        return Promise.all(refreshes);
    }

    async function getRegisteredAccounts() {
        const { data: accounts, error } = await db.from("BankAccounts")
            .select("BankAccountID,Name").eq("UserID", userId).order("Name");
        if (error) throw error;
        return accounts || [];
    }

    function populateBankSelect(select, accounts, placeholder) {
        select.replaceChildren();
        const firstOption = document.createElement("option");
        firstOption.value = "";
        firstOption.textContent = accounts.length ? placeholder : "Add a bank or e-wallet first";
        firstOption.disabled = true;
        firstOption.selected = true;
        select.appendChild(firstOption);

        accounts.forEach(function (account) {
            const option = document.createElement("option");
            option.value = account.BankAccountID;
            option.textContent = account.Name;
            select.appendChild(option);
        });
        select.disabled = accounts.length === 0;
    }

    function setBankSelectLoading(select) {
        const option = document.createElement("option");
        option.value = "";
        option.textContent = "Loading banks...";
        option.disabled = true;
        option.selected = true;
        select.replaceChildren(option);
        select.disabled = true;
    }

    // "Today" switch: ON = today's date, OFF = pick a date
    function updateDateField() {

        if (todayToggle.checked) {

            dateInput.value = getTodayDate();
            dateInput.disabled = true;
            dateHint.textContent = "Using today's date.";

        } else {

            dateInput.disabled = false;
            dateHint.textContent = "Pick the date of the transaction.";
            dateInput.focus();

        }

    }

    async function openBankTransfer() {
        form.reset();
        transferOperationId = createOperationId();
        document.getElementById("transactionModalTitle").textContent = "Bank Transfer";
        transactionType.value = "Bank Transfer";
        transactionType.disabled = true;
        setBankSelectLoading(senderSelect);
        setBankSelectLoading(receiverSelect);
        updateDateField();
        modal.hidden = false;
        document.body.classList.add("no-scroll");
        try {
            transferAccounts = await getRegisteredAccounts();
            populateBankSelect(senderSelect, transferAccounts, "Select a sender bank");
            populateBankSelect(receiverSelect, transferAccounts, "Select a receiver bank");
            senderSelect.focus();
        } catch (error) {
            logError("LOAD BANK TRANSFER OPTIONS", error);
            await showMessage("error", "Banks could not be loaded", "Refresh the page and try again.");
        }
    }

    function closeModal() {
        modal.hidden = true;
        document.body.classList.remove("no-scroll");
        openButton.focus();
    }

    async function openPayroll() {
        payrollForm.reset();
        payrollOperationId = createOperationId();
        document.getElementById("payrollDate").value = getTodayDate();
        setBankSelectLoading(payrollBank);
        payrollModal.hidden = false;
        document.body.classList.add("no-scroll");
        try {
            payrollAccounts = await getRegisteredAccounts();
            populateBankSelect(payrollBank, payrollAccounts, "Select a destination bank");
            if (payrollAccounts.length) payrollAmount.focus();
            else payrollBank.focus();
        } catch (error) {
            logError("LOAD PAYROLL BANK OPTIONS", error);
            await showMessage("error", "Banks could not be loaded", "Refresh the page and try again.");
        }
    }

    function updateDailyExpensesMode() {
        const enabled = dailyExpensesToggle.checked;
        document.getElementById("dailyExpensesState").textContent = enabled ? "On" : "Off";
        expenseCategory.disabled = enabled;
        expenseCategoryDefinition.disabled = enabled;
        expenseDate.disabled = enabled;

        if (enabled) {
            expenseCategory.value = "Daily Expenses";
            expenseCategoryDefinition.value = "Daily Expenses";
            expenseDate.value = getTodayDate();
        } else {
            expenseCategory.value = "";
            expenseCategoryDefinition.value = "";
        }
    }

    function updateExpensePaymentSource() {
        const enabled = expensePaymentSourceToggle.checked;
        document.getElementById("expensePaymentSourceState").textContent = enabled ? "Bank / E-Wallet" : "Cash";
        expenseBankGroup.hidden = !enabled;
        expenseBank.required = enabled;
        expenseBank.disabled = !enabled || expenseAccounts.length === 0;
        if (!enabled) expenseBank.value = "";
    }

    async function openExpenses() {
        expensesForm.reset();
        expenseOperationId = createOperationId();
        expenseDate.value = getTodayDate();
        setBankSelectLoading(expenseBank);
        updateDailyExpensesMode();
        updateExpensePaymentSource();
        expensesModal.hidden = false;
        document.body.classList.add("no-scroll");
        try {
            expenseAccounts = await getRegisteredAccounts();
            populateBankSelect(expenseBank, expenseAccounts, "Select a bank or e-wallet");
            updateExpensePaymentSource();
            expenseAmount.focus();
        } catch (error) {
            logError("LOAD EXPENSE PAYMENT OPTIONS", error);
            await showMessage("error", "Banks could not be loaded", "Refresh the page and try again.");
        }
    }

    function closeExpenses() {
        expensesModal.hidden = true;
        document.body.classList.remove("no-scroll");
        openButton.focus();
    }

    function closePayroll() {
        payrollModal.hidden = true;
        document.body.classList.remove("no-scroll");
        openButton.focus();
    }

    function closeTypeModal() {
        typeModal.hidden = true;
        document.body.classList.remove("no-scroll");
        openButton.focus();
    }

    openButton.addEventListener("click", function () {
        typeForm.reset();
        typeModal.hidden = false;
        document.body.classList.add("no-scroll");
        typeChoice.focus();
    });
    closeButton.addEventListener("click", closeModal);
    cancelButton.addEventListener("click", closeModal);
    todayToggle.addEventListener("change", updateDateField);
    document.getElementById("closeTransactionTypeModal").addEventListener("click", closeTypeModal);
    document.getElementById("cancelTransactionType").addEventListener("click", closeTypeModal);
    typeForm.addEventListener("submit", function (event) {
        event.preventDefault();
        if (typeChoice.value === "Bank Transfer") {
            typeModal.hidden = true;
            openBankTransfer();
        } else if (typeChoice.value === "Loan") {
            typeModal.hidden = true;
            openLoanPayment();
        } else if (typeChoice.value === "Payroll") {
            typeModal.hidden = true;
            openPayroll();
        } else if (typeChoice.value === "Expenses") {
            typeModal.hidden = true;
            openExpenses();
        } else {
            typeChoice.focus();
        }
    });

    // Escape key closes the modal (but not while a message box is open)
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.hidden && !isMessageOpen()) {
            closeModal();
        }
        if (event.key === "Escape" && !typeModal.hidden && !isMessageOpen()) {
            closeTypeModal();
        }
        if (event.key === "Escape" && !payrollModal.hidden && !isMessageOpen()) {
            closePayroll();
        }
        if (event.key === "Escape" && !expensesModal.hidden && !isMessageOpen()) {
            closeExpenses();
        }
    });
    document.getElementById("closePayrollModal").addEventListener("click", closePayroll);
    document.getElementById("cancelPayroll").addEventListener("click", closePayroll);
    document.getElementById("closeExpensesModal").addEventListener("click", closeExpenses);
    document.getElementById("cancelExpenses").addEventListener("click", closeExpenses);
    dailyExpensesToggle.addEventListener("change", updateDailyExpensesMode);
    expensePaymentSourceToggle.addEventListener("change", updateExpensePaymentSource);

    // Save the transaction
    form.addEventListener("submit", async function (event) {

        event.preventDefault();

        // STEP 1: Read the form
        const transaction = {
            date: dateInput.value,
            sender: transferAccounts.find(account => account.BankAccountID === senderSelect.value)?.Name || "",
            receiver: transferAccounts.find(account => account.BankAccountID === receiverSelect.value)?.Name || "",
            amount: getValue("amount"),
            type: getValue("transactionType"),
            purpose: getValue("purpose")
        };

        // STEP 2: Check the form
        const problem = validateTransaction(transaction);

        if (problem) {
            await showFormProblem(problem, "warning");
            return;
        }

        setButtonLoading(saveButton, true, "Saving...");

        try {

            // STEP 3: Make sure the user is still logged in
            const { data: userData, error: userError } = await db.auth.getUser();

            if (userError || !userData.user || userData.user.id !== userId) {

                await showMessage(
                    "warning",
                    "Session expired",
                    "Your login session has ended. Log in again to continue."
                );

                window.location.replace("../Login/Login.html");
                return;

            }

            // STEP 4: Save to Supabase
            // (left side = column name in the database)
            const { error } = await db.rpc("record_bank_transfer", {
                p_source_account_id: senderSelect.value,
                p_destination_account_id: receiverSelect.value,
                p_amount: Number(transaction.amount),
                p_date: transaction.date,
                p_purpose: transaction.purpose,
                p_operation_id: transferOperationId
            });

            if (error) throw error;

            // STEP 5: Close the modal and refresh the table
            setButtonLoading(saveButton, false);
            closeModal();

            refreshAfterSave().catch(function (loadError) {
                logError("REFRESH DASHBOARD", loadError);
            });

            await showMessage("success", "Transaction saved", "Your transaction was added to your records.");

        } catch (error) {

            logError("SAVE TRANSACTION", error);

            setButtonLoading(saveButton, false);
            await showFormProblem(getSaveProblem(error));

        }

    });

    payrollForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        const account = payrollAccounts.find(item => item.BankAccountID === payrollBank.value);
        const amount = Number(payrollAmount.value);
        const payrollDate = document.getElementById("payrollDate").value;
        const dateParts = payrollDate.split("-").map(Number);
        const parsedDate = dateParts.length === 3 && dateParts.every(Number.isInteger)
            ? new Date(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2]))
            : null;
        const validDate = parsedDate && Number.isFinite(parsedDate.getTime())
            && parsedDate.toISOString().slice(0, 10) === payrollDate
            && payrollDate <= getTodayDate();
        if (!account) {
            await showFormProblem({
                fieldId: "payrollBank",
                title: "Bank required",
                message: "Select a registered bank or e-wallet for this payroll deposit."
            }, "warning");
            return;
        }
        if (!validDate) {
            await showFormProblem({
                fieldId: "payrollDate",
                title: "Invalid payroll date",
                message: "Choose a valid payroll date that is today or earlier."
            }, "warning");
            return;
        }
        const amountCents = Math.round(amount * 100);
        if (!Number.isFinite(amount) || amountCents <= 0 || Math.abs(amount * 100 - amountCents) > 0.000001) {
            await showFormProblem({
                fieldId: "payrollAmount",
                title: "Invalid amount",
                message: "Enter an amount greater than zero with no more than two decimal places."
            }, "warning");
            return;
        }

        setButtonLoading(payrollSaveButton, true, "Saving...");
        try {
            const { data: userData, error: userError } = await db.auth.getUser();
            if (userError || !userData.user || userData.user.id !== userId) {
                await showMessage("warning", "Session expired", "Your login session has ended. Log in again to continue.");
                window.location.replace("../Login/Login.html");
                return;
            }

            const { error } = await db.rpc("record_payroll_transaction", {
                p_bank_account_id: account.BankAccountID,
                p_amount: amount,
                p_date: document.getElementById("payrollDate").value,
                p_operation_id: payrollOperationId
            });
            if (error) throw error;

            setButtonLoading(payrollSaveButton, false);
            closePayroll();
            refreshAfterSave().catch(function (loadError) {
                logError("REFRESH DASHBOARD AFTER PAYROLL", loadError);
            });
            await showMessage("success", "Payroll saved", "Your payroll deposit and account balance have been updated.");
        } catch (error) {
            logError("SAVE PAYROLL", error);
            setButtonLoading(payrollSaveButton, false);
            await showFormProblem(getSaveProblem(error));
        }
    });

    expensesForm.addEventListener("submit", async function (event) {
        event.preventDefault();

        const category = dailyExpensesToggle.checked ? "Daily Expenses" : expenseCategory.value.trim();
        const categoryDefinition = dailyExpensesToggle.checked
            ? "Daily Expenses"
            : expenseCategoryDefinition.value.trim();
        const expenseDate = dailyExpensesToggle.checked ? getTodayDate() : document.getElementById("expenseDate").value;
        const expenseTitle = expenseName.value.trim();
        const paymentSource = expensePaymentSourceToggle.checked ? "Bank / E-Wallet" : "Cash";
        const bankAccount = expensePaymentSourceToggle.checked
            ? expenseAccounts.find(account => account.BankAccountID === expenseBank.value)
            : null;
        const amount = Number(expenseAmount.value);
        const amountCents = Math.round(amount * 100);
        const dateParts = expenseDate.split("-").map(Number);
        const parsedDate = dateParts.length === 3 && dateParts.every(Number.isInteger)
            ? new Date(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2]))
            : null;
        const dateIsValid = parsedDate && Number.isFinite(parsedDate.getTime())
            && parsedDate.toISOString().slice(0, 10) === expenseDate;

        if (!Number.isFinite(amount) || amountCents <= 0 || Math.abs(amount * 100 - amountCents) > 0.000001) {
            await showFormProblem({
                fieldId: "expenseAmount",
                title: "Invalid amount",
                message: "Enter an amount greater than zero with no more than two decimal places."
            }, "warning");
            return;
        }
        if (!category) {
            await showFormProblem({
                fieldId: "expenseCategory",
                title: "Category required",
                message: "Enter a category for this expense."
            }, "warning");
            return;
        }
        if (!categoryDefinition) {
            await showFormProblem({
                fieldId: "expenseCategoryDefinition",
                title: "Category definition required",
                message: "Enter a definition for this expense category."
            }, "warning");
            return;
        }
        if (!expenseTitle) {
            await showFormProblem({
                fieldId: "expenseName",
                title: "Expense name required",
                message: "Describe what this expense was for."
            }, "warning");
            return;
        }
        if (!dateIsValid) {
            await showFormProblem({
                fieldId: "expenseDate",
                title: "Invalid date",
                message: "Select a valid expense date."
            }, "warning");
            return;
        }
        if (expensePaymentSourceToggle.checked && !bankAccount) {
            await showFormProblem({
                fieldId: "expenseBank",
                title: "Bank required",
                message: "Select a registered bank or e-wallet for this expense."
            }, "warning");
            return;
        }

        setButtonLoading(expenseSaveButton, true, "Saving...");
        try {
            const { data: userData, error: userError } = await db.auth.getUser();
            if (userError || !userData.user || userData.user.id !== userId) {
                await showMessage("warning", "Session expired", "Your login session has ended. Log in again to continue.");
                window.location.replace("../Login/Login.html");
                return;
            }

            const { error } = await db.rpc("record_expense_transaction", {
                p_amount: amountCents / 100,
                p_date: expenseDate,
                p_category: category,
                p_category_definition: categoryDefinition,
                p_expense_name: expenseTitle,
                p_payment_source: paymentSource,
                p_bank_account_id: bankAccount ? bankAccount.BankAccountID : null,
                p_notes: expenseNotes.value.trim() || null,
                p_operation_id: expenseOperationId
            });
            if (error) throw error;

            setButtonLoading(expenseSaveButton, false);
            closeExpenses();
            let refreshed = true;
            try {
                await refreshAfterSave();
            } catch (refreshError) {
                refreshed = false;
                logError("REFRESH DASHBOARD AFTER EXPENSE", refreshError);
            }
            await showMessage("success", "Expense saved", refreshed
                ? "Your expense and payment source have been recorded."
                : "Your expense was saved, but the dashboard could not refresh. Refresh the page to reload it.");
        } catch (error) {
            logError("SAVE EXPENSE", error);
            setButtonLoading(expenseSaveButton, false);
            await showFormProblem(getSaveProblem(error));
        }
    });

}

function setupLoanPaymentModal(userId, afterPayment) {

    const modal = document.getElementById("loanPaymentModal");
    const form = document.getElementById("loanPaymentForm");
    if (!modal || !form) return { open: function () {} };

    const dateInput = document.getElementById("loanPaymentDate");
    const todayToggle = document.getElementById("loanPaymentTodayToggle");
    const dateHint = document.getElementById("loanPaymentDateHint");
    const accountSelect = document.getElementById("payInAccount");
    const loanSelect = document.getElementById("paymentLoanSelect");
    const monthGroup = document.getElementById("paymentMonthGroup");
    const monthSelect = document.getElementById("paymentMonthSelect");
    const amountInput = document.getElementById("loanPaymentAmount");
    const autoToggle = document.getElementById("autoPaymentToggle");
    const balanceInput = document.getElementById("paymentLoanBalance");
    const amountHint = document.getElementById("paymentAmountHint");
    const submitButton = document.getElementById("proceedLoanPayment");
    const adjustmentInput = document.getElementById("loanAdjustment");
    let loans = [];
    let schedules = [];
    let payments = [];
    let accounts = [];
    let paymentOperationId = "";

    function cents(value) {
        return Math.round(Number(value) * 100);
    }

    function paymentTotal(loanId) {
        return payments.filter(payment => payment.LoanID === loanId)
            .reduce((sum, payment) => sum + cents(payment.Amount), 0);
    }

    function loanRemainingCents(loan) {
        return Math.max(0, cents(loan.OriginalAmount) - paymentTotal(loan.LoanID));
    }

    function schedulePaidCents(scheduleId) {
        return payments.filter(payment => payment.ScheduleID === scheduleId)
            .reduce((sum, payment) => sum + cents(payment.Amount), 0);
    }

    function scheduleRemainingCents(schedule) {
        return Math.max(0, cents(schedule.AmountDue) - schedulePaidCents(schedule.ScheduleID));
    }

    function hasMonthlySchedule(loan) {
        return loan.MonthlyRequired === true
            || (loan.MonthlyRequired == null && schedules.some(schedule => schedule.LoanID === loan.LoanID));
    }

    function selectedLoan() {
        return loans.find(loan => loan.LoanID === loanSelect.value) || null;
    }

    function selectedSchedule() {
        return schedules.find(schedule => schedule.ScheduleID === monthSelect.value) || null;
    }

    function updatePaymentDate() {
        if (todayToggle.checked) {
            dateInput.value = getTodayDate();
            dateInput.disabled = true;
            dateHint.textContent = "Using today's date.";
        } else {
            dateInput.disabled = false;
            dateHint.textContent = "Pick the actual date of this payment.";
            dateInput.focus();
        }
    }

    function populateAccounts() {
        accountSelect.replaceChildren();
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = accounts.length ? "Select an account" : "Add a bank or e-wallet first";
        accountSelect.appendChild(placeholder);
        accounts.forEach(account => {
            const option = document.createElement("option");
            option.value = account.BankAccountID;
            option.textContent = `${account.Name} (${formatPeso(account.Balance)})`;
            accountSelect.appendChild(option);
        });
        accountSelect.disabled = accounts.length === 0;
    }

    function populateLoans(selectedId) {
        loanSelect.replaceChildren();
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = loans.length ? "Select a loan" : "No loans available";
        loanSelect.appendChild(placeholder);
        loans.forEach(loan => {
            const option = document.createElement("option");
            option.value = loan.LoanID;
            const monthlyAmount = Number(loan.MonthlyAmount);
            const monthlyText = Number.isFinite(monthlyAmount) && monthlyAmount > 0
                ? `${formatPeso(monthlyAmount)}/month`
                : "No fixed monthly amount";
            option.textContent = `${loan.Name} – ${monthlyText}`;
            option.disabled = loan.Status !== "active" || loanRemainingCents(loan) <= 0;
            loanSelect.appendChild(option);
        });
        loanSelect.disabled = loans.length === 0;
        if (selectedId && loans.some(loan => loan.LoanID === selectedId)) {
            loanSelect.value = selectedId;
        }
    }

    function populateMonths(loan, requestedScheduleId) {
        monthSelect.replaceChildren();
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "Select a month";
        monthSelect.appendChild(placeholder);
        const loanSchedules = schedules.filter(schedule => schedule.LoanID === loan.LoanID)
            .sort((a, b) => a.DueDate.localeCompare(b.DueDate));
        loanSchedules.forEach(schedule => {
            const remaining = scheduleRemainingCents(schedule);
            const option = document.createElement("option");
            option.value = schedule.ScheduleID;
            const dueDate = new Date(`${schedule.DueDate}T00:00:00`);
            const label = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric" }).format(dueDate);
            option.textContent = `${label} – due ${formatDate(schedule.DueDate)} – remaining ${formatPeso(remaining / 100)}${remaining === 0 ? " (Paid)" : ""}`;
            option.disabled = remaining === 0;
            monthSelect.appendChild(option);
        });

        if (requestedScheduleId && loanSchedules.some(schedule => schedule.ScheduleID === requestedScheduleId
            && scheduleRemainingCents(schedule) > 0)) {
            monthSelect.value = requestedScheduleId;
        } else {
            const firstAvailable = loanSchedules.find(schedule => scheduleRemainingCents(schedule) > 0);
            if (firstAvailable) monthSelect.value = firstAvailable.ScheduleID;
        }
    }

    function updatePaymentFields() {
        const loan = selectedLoan();
        const remainingLoan = loan ? loanRemainingCents(loan) : 0;
        balanceInput.value = loan ? formatPeso(remainingLoan / 100) : "";
        adjustmentInput.value = formatPeso(0);

        if (!loan) {
            monthGroup.hidden = false;
            monthSelect.disabled = true;
            autoToggle.checked = false;
            autoToggle.disabled = true;
            amountInput.readOnly = false;
            amountInput.value = "";
            amountInput.removeAttribute("max");
            amountHint.textContent = "Select a loan to continue.";
            return;
        }

        const monthly = hasMonthlySchedule(loan);
        monthGroup.hidden = !monthly;
        monthSelect.disabled = !monthly;
        if (!monthly) {
            monthSelect.value = "";
            autoToggle.checked = false;
            autoToggle.disabled = true;
            amountInput.readOnly = false;
            amountInput.max = (remainingLoan / 100).toFixed(2);
            if (!amountInput.value || amountInput.readOnly) amountInput.value = "";
            amountHint.textContent = `Manual payment. Maximum available loan balance: ${formatPeso(remainingLoan / 100)}.`;
            return;
        }

        const schedule = selectedSchedule();
        const remainingInstallment = schedule ? scheduleRemainingCents(schedule) : 0;
        autoToggle.disabled = !schedule;
        amountInput.readOnly = autoToggle.checked;
        if (autoToggle.checked && schedule) {
            amountInput.value = (Math.min(remainingInstallment, remainingLoan) / 100).toFixed(2);
        } else if (!schedule) {
            amountInput.value = "";
        }
        const maxAmount = schedule ? Math.min(remainingInstallment, remainingLoan) : 0;
        if (schedule) amountInput.max = (maxAmount / 100).toFixed(2);
        else amountInput.removeAttribute("max");
        amountHint.textContent = schedule
            ? `Remaining installment: ${formatPeso(remainingInstallment / 100)}.`
            : "Select an unpaid payment month.";
    }

    async function loadPaymentData() {
        const results = await Promise.all([
            db.from("Loans").select("LoanID,Name,Vendor,OriginalAmount,MonthlyAmount,DateOfLoan,DueDay,DurationMonths,MonthlyRequired,Status").eq("UserID", userId),
            db.from("LoanPaymentSchedules").select("ScheduleID,LoanID,PeriodNumber,DueDate,AmountDue").eq("UserID", userId),
            db.from("LoanPayments").select("PaymentID,LoanID,ScheduleID,BankAccountID,Amount,PaymentDate,MonthOfPayment,Adjustment").eq("UserID", userId),
            db.from("BankAccounts").select("BankAccountID,Name,Balance").eq("UserID", userId).order("Name")
        ]);
        for (const result of results) if (result.error) throw result.error;
        loans = results[0].data || [];
        schedules = results[1].data || [];
        payments = results[2].data || [];
        accounts = results[3].data || [];
        populateAccounts();
        populateLoans(loanSelect.value);
        updatePaymentFields();
    }

    function close() {
        modal.hidden = true;
        document.body.classList.remove("no-scroll");
        const focusTarget = document.getElementById("addTransactionBtn") || document.getElementById("addLoanButton");
        if (focusTarget) focusTarget.focus();
    }

    async function open(loanId, scheduleId) {
        form.reset();
        paymentOperationId = createOperationId();
        todayToggle.checked = true;
        autoToggle.checked = false;
        dateInput.disabled = true;
        updatePaymentDate();
        monthGroup.hidden = false;
        modal.hidden = false;
        document.body.classList.add("no-scroll");
        submitButton.disabled = true;
        try {
            await loadPaymentData();
            populateLoans(loanId || "");
            const loan = selectedLoan();
            autoToggle.checked = Boolean(loan && hasMonthlySchedule(loan));
            if (loan && hasMonthlySchedule(loan)) populateMonths(loan, scheduleId);
            updatePaymentFields();
            adjustmentInput.value = formatPeso(0);
            submitButton.disabled = false;
            loanSelect.focus();
        } catch (error) {
            logError("LOAD LOAN PAYMENT OPTIONS", error);
            close();
            await showMessage("error", "Unable to load payment options", error.message || "Refresh the page and try again.");
        }
    }

    document.getElementById("closeLoanPayment").addEventListener("click", close);
    document.getElementById("cancelLoanPayment").addEventListener("click", close);
    todayToggle.addEventListener("change", updatePaymentDate);
    loanSelect.addEventListener("change", function () {
        const loan = selectedLoan();
        autoToggle.checked = Boolean(loan && hasMonthlySchedule(loan));
        if (loan && hasMonthlySchedule(loan)) populateMonths(loan);
        else {
            monthSelect.replaceChildren();
            const option = document.createElement("option");
            option.value = "";
            option.textContent = "Not applicable";
            monthSelect.appendChild(option);
        }
        amountInput.value = "";
        updatePaymentFields();
    });
    monthSelect.addEventListener("change", updatePaymentFields);
    autoToggle.addEventListener("change", updatePaymentFields);
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.hidden && !isMessageOpen()) close();
    });

    form.addEventListener("submit", async function (event) {
        event.preventDefault();
        const loan = selectedLoan();
        const schedule = loan && hasMonthlySchedule(loan) ? selectedSchedule() : null;
        const account = accounts.find(item => item.BankAccountID === accountSelect.value);
        const amount = Number(amountInput.value);
        const amountCents = Math.round(amount * 100);
        const paymentDate = dateInput.value;
        const dateParts = paymentDate.split("-").map(Number);
        const parsedDate = dateParts.length === 3 && dateParts.every(Number.isInteger)
            ? new Date(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2]))
            : null;
        const validDate = parsedDate && Number.isFinite(parsedDate.getTime())
            && parsedDate.toISOString().slice(0, 10) === paymentDate;

        if (!validDate || (todayToggle.checked && paymentDate !== getTodayDate())) {
            await showFormProblem({ fieldId: "loanPaymentDate", title: "Invalid payment date", message: "Choose a valid payment date." }, "warning");
            return;
        }
        if (!account) {
            await showFormProblem({ fieldId: "payInAccount", title: "Payment account required", message: "Select one of your bank or e-wallet accounts." }, "warning");
            return;
        }
        if (!loan || loan.Status !== "active" || loanRemainingCents(loan) <= 0) {
            await showFormProblem({ fieldId: "paymentLoanSelect", title: "Loan unavailable", message: "Select an active loan with a remaining balance." }, "warning");
            return;
        }
        if (hasMonthlySchedule(loan) && !schedule) {
            await showFormProblem({ fieldId: "paymentMonthSelect", title: "Payment month required", message: "Select an unpaid or partially paid installment." }, "warning");
            return;
        }
        if (!Number.isFinite(amount) || amountCents <= 0 || Math.abs(amount * 100 - amountCents) > 0.000001) {
            await showFormProblem({ fieldId: "loanPaymentAmount", title: "Invalid amount", message: "Enter an amount greater than zero with no more than two decimal places." }, "warning");
            return;
        }
        const limitCents = schedule
            ? Math.min(scheduleRemainingCents(schedule), loanRemainingCents(loan))
            : loanRemainingCents(loan);
        if (amountCents > limitCents) {
            await showFormProblem({ fieldId: "loanPaymentAmount", title: "Amount exceeds the balance", message: `The maximum payment for this selection is ${formatPeso(limitCents / 100)}.` }, "warning");
            return;
        }
        if (amountCents > cents(account.Balance)) {
            await showFormProblem({ fieldId: "payInAccount", title: "Insufficient account balance", message: "Choose an account with enough available funds." }, "warning");
            return;
        }

        setButtonLoading(submitButton, true, "Processing...");
        try {
            const { data: authData, error: authError } = await db.auth.getUser();
            if (authError || authData.user?.id !== userId) throw new Error("Your login session changed. Please sign in again.");
            const { error } = await db.rpc("record_loan_payment", {
                p_loan_id: loan.LoanID,
                p_schedule_id: schedule ? schedule.ScheduleID : null,
                p_bank_account_id: account.BankAccountID,
                p_amount: amountCents / 100,
                p_payment_date: paymentDate,
                p_operation_id: paymentOperationId
            });
            if (error) throw error;

            setButtonLoading(submitButton, false);
            close();
            let refreshed = true;
            try {
                await loadPaymentData();
                if (typeof afterPayment === "function") await afterPayment();
            } catch (refreshError) {
                refreshed = false;
                logError("REFRESH AFTER LOAN PAYMENT", refreshError);
            }
            await showMessage("success", "Payment recorded", refreshed
                ? "Your loan payment, account balance, and transaction have been updated."
                : "The payment was saved, but some page data could not refresh. Refresh the page to reload it.");
        } catch (error) {
            logError("RECORD LOAN PAYMENT", error);
            setButtonLoading(submitButton, false);
            await showMessage("error", "Payment not recorded", error.message || "The payment could not be saved.");
        }
    });

    return { open: open };

}
