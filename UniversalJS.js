// iSave | Shared scripts for all pages

// --- Supabase connection ---
// All pages use one Supabase client. The database controls access to each user’s rows.

const SUPABASE_URL = "https://yvmaiuaitwyhkhsxvari.supabase.co";
const SUPABASE_KEY = "sb_publishable_O1BFpAxcpbB_Clh3ragvKQ_Az6Jvviy";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// --- Message dialog ---
// Example: await showMessage("error", "Title", "Message");
// The promise resolves when the user dismisses the dialog.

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

// --- Form and error helpers ---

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

// Build a text element for a card or a table without treating user input as HTML.
function createTextElement(tag, text, className = "") {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    return element;
}

// Opening a dialog stops the page behind it from scrolling.
function showDialog(dialog) {
    dialog.hidden = false;
    document.body.classList.add("no-scroll");
}

function closeDialog(dialog, returnFocus) {
    dialog.hidden = true;
    document.body.classList.remove("no-scroll");
    if (returnFocus) returnFocus.focus();
}

// Keep the button text and its accessibility state in sync.
function toggleSchedule(button, panel) {
    panel.hidden = !panel.hidden;
    button.setAttribute("aria-expanded", String(!panel.hidden));
    button.textContent = panel.hidden ? "View" : "Hide";
}

// "Today" locks the field. Switching it off lets the user choose the date.
function updateDateInput(toggle, input, hint, manualHint) {
    if (toggle.checked) {
        input.value = getTodayDate();
        input.disabled = true;
        hint.textContent = "Using today's date.";
    } else {
        input.disabled = false;
        hint.textContent = manualHint;
        input.focus();
    }
}

// --- Searchable categories and vendors ---
const expenseCategories = {
    label: "Expense Categories",
    items: [
        "Food and Drinks",
        "Transportation",
        "Loads & Internet",
        "Groceries & Shopping",
        "Health & Medical",
        "Housing",
        "Education",
        "Family & Support",
        "Travel & Vacation",
        "Electronic & Gadgets",
        "Others"
    ]
};

const traditionalBanks = {
    label: "Traditional Banks",
    items: [
        "BDO",
        "BPI",
        "Metrobank",
        "UnionBank",
        "Security Bank",
        "RCBC",
        "EastWest Bank",
        "China Bank",
        "PNB",
        "PSBank",
        "CIMB Bank",
        "AUB"
    ]
};

function setupSearchableDropdown(input, groups, { maxHeight = 240, showSelection = false } = {}) {
    const modal = input.closest(".transaction-modal");
    const formBody = input.closest(".form-body");
    const list = document.createElement("div");
    list.id = `${input.id}Options`;
    list.className = "dropdown-options";
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", input.labels[0].textContent);
    list.hidden = true;
    modal.appendChild(list);
    input.setAttribute("aria-controls", list.id);
    let options = [];
    let activeIndex = -1;
    let previousValue = "";

    // Only return a listed item, with its original spelling.
    function getValue() {
        const text = input.value.trim().toLowerCase();
        return groups.flatMap(group => group.items).find(value => value.toLowerCase() === text) || "";
    }

    function close() {
        list.hidden = true;
        input.setAttribute("aria-expanded", "false");
        input.removeAttribute("aria-activedescendant");
    }

    // Keep the list outside the scrolling form body so the last items stay reachable.
    function positionList() {
        if (list.hidden) return;
        const field = input.getBoundingClientRect();
        const body = formBody.getBoundingClientRect();
        if (field.bottom <= body.top || field.top >= body.bottom) {
            close();
            return;
        }
        const dialog = modal.getBoundingClientRect();
        const top = window.visualViewport?.offsetTop || 0;
        const height = window.visualViewport?.height || window.innerHeight;
        const below = top + height - field.bottom - 12;
        const above = field.top - top - 12;
        const openAbove = below < maxHeight && above > below;
        list.style.width = `${field.width}px`;
        list.style.left = `${field.left - dialog.left}px`;
        list.style.maxHeight = `${Math.min(maxHeight, openAbove ? above : below)}px`;
        list.style.top = openAbove ? "auto" : `${field.bottom - dialog.top + 4}px`;
        list.style.bottom = openAbove ? `${dialog.bottom - field.top + 4}px` : "auto";
    }

    function selectOption(option) {
        input.value = option.textContent;
        previousValue = input.value;
        close();
        input.dispatchEvent(new Event("change", { bubbles: true }));
    }

    function showOptions(query = "") {
        if (input.readOnly) return;
        const search = query.trim().toLowerCase();
        list.replaceChildren();
        options = [];
        activeIndex = -1;
        input.removeAttribute("aria-activedescendant");

        for (const group of groups) {
            const matches = group.items.filter(item => item.toLowerCase().includes(search));
            if (!matches.length) continue;
            const section = document.createElement("div");
            if (group.label) {
                section.setAttribute("role", "group");
                section.setAttribute("aria-label", group.label);
                section.appendChild(createTextElement("div", group.label, "dropdown-heading"));
            }
            for (const item of matches) {
                const option = createTextElement("div", item, "dropdown-option");
                // Optional details appear in the list, never in the selected value.
                if (group.detail) option.dataset.detail = group.detail(item);
                option.id = `${list.id}-${options.length}`;
                option.setAttribute("role", "option");
                const selected = showSelection && !search && item === input.value;
                option.setAttribute("aria-selected", String(selected));
                if (selected) activeIndex = options.length;
                option.addEventListener("click", () => selectOption(option));
                options.push(option);
                section.appendChild(option);
            }
            list.appendChild(section);
        }
        if (!options.length) {
            list.appendChild(createTextElement("div", "No matches found", "dropdown-empty"));
        }
        list.hidden = false;
        list.scrollTop = 0;
        input.setAttribute("aria-expanded", "true");
        positionList();
    }

    list.addEventListener("mousedown", event => event.preventDefault());
    input.addEventListener("focus", function () {
        previousValue = getValue();
    });
    input.addEventListener("click", function () {
        if (list.hidden && !input.readOnly) {
            if (!showSelection) input.select();
            showOptions();
        }
    });
    input.addEventListener("input", () => showOptions(input.value));
    input.addEventListener("blur", function () {
        close();
        if (!input.disabled) input.value = getValue();
    });
    input.form.addEventListener("reset", close);
    formBody.addEventListener("scroll", positionList);
    window.addEventListener("resize", positionList);
    window.visualViewport?.addEventListener("resize", positionList);
    window.visualViewport?.addEventListener("scroll", positionList);

    input.addEventListener("keydown", function (event) {
        if (event.isComposing || input.readOnly) return;
        if (event.key === "Escape" && !list.hidden) {
            event.preventDefault();
            event.stopPropagation();
            input.value = previousValue;
            close();
            if (showSelection) input.dispatchEvent(new Event("change", { bubbles: true }));
        } else if (event.key === "Enter" && !list.hidden) {
            event.preventDefault();
            const value = getValue();
            const option = options[activeIndex] || options.find(item => item.textContent === value);
            if (option) selectOption(option);
            else if (options.length === 1) selectOption(options[0]);
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (list.hidden) showOptions();
            if (!options.length) return;
            if (activeIndex >= 0) options[activeIndex].setAttribute("aria-selected", "false");
            const step = event.key === "ArrowDown" ? 1 : -1;
            if (activeIndex < 0 && step < 0) activeIndex = 0;
            activeIndex = (activeIndex + step + options.length) % options.length;
            const option = options[activeIndex];
            option.setAttribute("aria-selected", "true");
            input.setAttribute("aria-activedescendant", option.id);
            option.scrollIntoView({ block: "nearest" });
        }
    });

    return getValue;
}

// A legacy bank named Cash keeps its original behavior unless it was registered as cash.
function isCashAccount(account) {
    return account.Name === "Cash" && account.Vendor === "Cash";
}

// --- Amounts and loan balances ---
// Work in centavos when comparing payments with balances.
function toCents(value) {
    return Math.round(Number(value) * 100);
}

function hasExtraDecimals(amount) {
    // Ignore the tiny rounding errors that occur with decimal numbers in JavaScript.
    return Math.abs(amount * 100 - toCents(amount)) > 0.000001;
}

function loanPayableCents(loan) {
    // Older loans do not have stored interest terms. Keep their original payment limit.
    return toCents(loan.TotalPayable ?? loan.OriginalAmount);
}

function loanPaidCents(loan, payments) {
    return payments
        .filter(payment => payment.LoanID === loan.LoanID)
        .reduce((sum, payment) => sum + toCents(payment.Amount), toCents(loan.PreviouslyPaid || 0));
}

function schedulePaidCents(schedule, payments) {
    if (schedule.completedBeforeImport) return toCents(schedule.AmountDue);
    return payments
        .filter(payment => payment.ScheduleID === schedule.ScheduleID)
        .reduce((sum, payment) => sum + toCents(payment.Amount), 0);
}

function loanRemainingCents(loan, payments) {
    return Math.max(0, loanPayableCents(loan) - loanPaidCents(loan, payments));
}

function scheduleRemainingCents(schedule, payments) {
    return Math.max(0, toCents(schedule.AmountDue) - schedulePaidCents(schedule, payments));
}

// Only real cash movements affect the net. Borrowed funds are separate from earned income.
function getTransactionTotals(transactions) {
    let income = 0;
    let expenses = 0;
    let proceeds = 0;
    for (const transaction of transactions) {
        const type = getTransactionType(transaction);
        const amount = toCents(transaction.Amount) || 0;
        if (type === "income") income += amount;
        if (type === "expenses") expenses += amount;
        if (type === "proceeds") proceeds += amount;
    }
    return {
        income: income / 100,
        expenses: expenses / 100,
        proceeds: proceeds / 100,
        net: (income + proceeds - expenses) / 100,
        savingsRate: income === 0 ? null : (income - expenses) * 100 / income
    };
}

function getMonthToDateTotals(transactions, today = getTodayDate()) {
    // Transactions.Date is an ISO calendar date, independent of when the row was saved.
    const firstDay = today.slice(0, 7) + "-01";
    return getTransactionTotals(transactions.filter(row => row.Date >= firstDay && row.Date <= today));
}

// --- Table columns ---
// Each label doubles as the column title on small screens.

const TRANSACTION_COLUMNS = [
    {
        label: "Transaction Date",
        className: "cell-date",
        value: item => formatTransactionDate(item.created_at)
    },
    {
        label: "Date of Transaction",
        className: "cell-date",
        value: item => formatTransactionDate(item.Date)
    },
    { label: "Transaction Name", className: "cell-transaction", value: getTransactionTitle },
    { label: "Category", className: "cell-category", value: getTransactionCategory },
    { label: "Payment", className: "cell-source", value: getTransactionPaymentSource },
    { label: "Amount", className: "cell-amount", value: formatTransactionAmount },
    { label: "Action", className: "cell-action" }
];

const DASHBOARD_TRANSACTION_LIMIT = 5;
const TRANSACTION_FETCH_PAGE_SIZE = 500;

// --- Formatting helpers ---

// 1500 -> "₱1,500.00"
function formatPesoAmount(amount) {
    return new Intl.NumberFormat("en-PH", {
        style: "currency",
        currency: "PHP"
    }).format(amount);
}

// Blank transaction values are displayed as empty cells.
function formatPeso(value) {
    if (value === null || value === "" || isNaN(Number(value))) return "";
    return formatPesoAmount(Number(value));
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

// Use the Philippine calendar day for saved timestamps. A form date has no time zone.
const transactionDateFormat = new Intl.DateTimeFormat("en-US", {
    month: "short", day: "2-digit", year: "numeric", timeZone: "Asia/Manila"
});
const transactionMonthFormat = new Intl.DateTimeFormat("en-US", {
    month: "long", year: "numeric", timeZone: "UTC"
});

function formatTransactionDate(value, format = transactionDateFormat) {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : format.format(date);
}

// Older entries may have a transaction name but no Type column.
function getTransactionType(transaction) {
    const type = String(transaction.Type || "").toLowerCase();
    if (type === "closure") return "closure";
    if (type === "goal contribution") return "savings";
    if (type === "loan proceeds") return "proceeds";
    if (type === "loan registration" || type === "bill registration") return "registration";
    // Legacy registrations recorded an expense but never moved money.
    if (isNewLoan(transaction) && isLoanTransaction(transaction)) return "registration";
    if (type === "income" || type === "expenses" || type === "transfer") return type;
    const name = String(transaction.Transaction || "").toLowerCase();
    if (name === "bank transfer") return "transfer";
    if (name === "expenses" || name === "loan" || name.startsWith("pay loan:")) return "expenses";
    return "income";
}

function isLoanTransaction(transaction) {
    const category = String(transaction.Category || "").toLowerCase();
    if (transaction.LoanID || category === "add loan" || category === "pay loan") return true;

    // Only infer a loan from free text when an older row has no specific category.
    if (category && category !== "expenses" && category !== "loan") return false;
    const name = String(transaction.Transaction || "");
    return (
        /^(add loan|pay loan):/i.test(name) ||
        /^loan payment:/i.test(transaction.Purpose) ||
        name.toLowerCase() === "loan"
    );
}

function isNewLoan(transaction) {
    return /^add loan$/i.test(transaction.Category) || /^add loan:/i.test(transaction.Transaction);
}

function getLoanName(transaction) {
    const name = String(transaction.Transaction || "").trim();
    const title = name.match(/^(?:add loan|pay loan|loan proceeds):\s*(.+)$/i);
    const purpose = String(transaction.Purpose || "").match(/^loan payment:\s*(.+)$/i);
    return (
        transaction.Loan?.Name ||
        transaction.ExpenseName ||
        title?.[1] ||
        purpose?.[1] ||
        (/^(loan|expenses)$/i.test(name) ? "" : name)
    );
}

function isPayroll(transaction) {
    return (
        getTransactionType(transaction) === "income" &&
        (transaction.Transaction === "Payroll" ||
            transaction.Category === "Payroll" ||
            Boolean(transaction.Payroll))
    );
}

// Opening balances are stored as income but have a neutral label in the history.
function transactionDisplayType(transaction) {
    const type = getTransactionType(transaction);
    return type === "income" && transaction.Category === "Add Bank" ? "opening" : type;
}

// Build the same names for the transaction list, details, search and CSV.
function getTransactionTitle(transaction) {
    const name = String(transaction.Transaction || "");
    const type = transactionDisplayType(transaction);
    if (type === "closure" || type === "savings") return name;
    const loan = transaction.Loan;
    const dueMonth = formatTransactionDate(transaction.BillPayment?.DueDate || transaction.Schedule?.DueDate, transactionMonthFormat);
    if (type === "transfer") {
        if (transaction.Category === "Withdrawal") {
            return transaction.Sender ? `Withdraw from ${transaction.Sender}` : name || "Withdrawal";
        }
        if (transaction.Category === "Deposit") {
            return transaction.Reciever ? `Deposit to ${transaction.Reciever}` : name || "Deposit";
        }
        return transaction.Reciever ? `Transfer to ${transaction.Reciever}` : "Bank Transfer";
    }
    if (type === "opening") {
        const account = transaction.Reciever || transaction.Sender || name.replace(/^Add Bank: */i, "");
        return account ? `${account} · Account added` : "Account added";
    }
    // Preserve the original name, vendor and category even if the source changes.
    if (type === "registration" && /^(loan|bill) registration$/i.test(transaction.Type)) return name;
    if (type === "proceeds" || type === "registration") {
        const vendor = loan?.Vendor || (type === "proceeds" ? transaction.Sender : transaction.Reciever);
        return [getLoanName(transaction), vendor, loan?.Category].filter(Boolean).join(" · ") || "Loan";
    }
    if (transaction.BillPayment?.DueDate) {
        return [transaction.ExpenseName || name, dueMonth].filter(Boolean).join(" · ");
    }
    if (isLoanTransaction(transaction)) {
        const loanName = getLoanName(transaction) || "Loan";
        return dueMonth ? `${loanName} · ${dueMonth} installment` : loanName;
    }
    if (type === "expenses") {
        const category = transaction.Category?.trim();
        const expense = transaction.ExpenseName?.trim() || (/^expenses$/i.test(name) ? "" : name);
        if (!category || category.toLowerCase() === expense.toLowerCase()) return expense || "Expenses";
        return expense ? `${category} · ${expense}` : category;
    }
    if (isPayroll(transaction)) {
        const cutoff = ({ 1: "1st", 2: "2nd" })[transaction.Payroll] || transaction.Payroll;
        const month = formatTransactionDate(transaction.Date, transactionMonthFormat);
        return [month, cutoff ? `${cutoff} Payroll` : "Payroll"].filter(Boolean).join(" · ");
    }
    if (transaction.Type) return name;
    return name || transaction.Purpose || "Transaction";
}

function getTransactionCategory(transaction) {
    const type = transactionDisplayType(transaction);
    if (type === "closure" || type === "savings") return transaction.Category;
    if (type === "transfer") {
        return ["Withdrawal", "Deposit"].includes(transaction.Category) ? transaction.Category : "Bank Transfer";
    }
    if (type === "proceeds") return "Loan Proceeds";
    if (type === "registration") return isBillRegistration(transaction) ? "Bill Registration" : "Existing Loan";
    if (type === "opening") return "Opening Balance";
    if (transaction.BillPayment?.DueDate) return "Bill Payment";
    if (isLoanTransaction(transaction)) return "Loan Payment";
    if (type === "expenses") return "Expenses";
    if (isPayroll(transaction)) return "Income";
    if (transaction.Category) return transaction.Category;
    return transaction.Transaction === "Daily Allowance" ? "Daily Allowance" : "Payroll";
}

// The database uses the spelling "Reciever" for the receiving account.
function getTransactionPaymentSource(transaction, accounts) {
    const account = accounts.get(transaction.BankAccountID);
    const type = transactionDisplayType(transaction);
    if (type === "transfer" || type === "proceeds") {
        const sender = transaction.Sender || (type === "transfer" ? account : transaction.Loan?.Vendor);
        const receiver = transaction.Reciever ||
            (type === "transfer" ? accounts.get(transaction.DestinationBankAccountID) : account);
        return [sender, receiver].filter(Boolean).join(" → ") || "—";
    }
    if (type === "closure") return transaction.PaymentSource || "No Cash Movement";
    if (type === "registration") return "No cash movement";
    if (type === "opening") return account || transaction.PaymentSource || transaction.Reciever || "—";
    let from = transaction.Sender;
    let to = transaction.Reciever;
    if (type === "income") {
        to ||= account || transaction.PaymentSource;
    } else {
        from ||= account || transaction.PaymentSource;
        if (transaction.BillPayment?.DueDate) {
            // Bill payments store the vendor at payment time, even if the bill is later edited.
            const suffix = " | Due " + transaction.BillPayment.DueDate;
            if (transaction.Notes?.endsWith(suffix)) to = transaction.Notes.slice(0, -suffix.length);
        } else if (type === "expenses") {
            to ||= transaction.Loan?.Vendor || transaction.ExpenseName;
        }
    }
    return from && to && from !== to ? `${from} → ${to}` : from || to || "—";
}

function isBillRegistration(transaction) {
    return /^bill registration$/i.test(transaction.Type);
}

function formatTransactionAmount(transaction) {
    const type = transactionDisplayType(transaction);
    const prefix = { income: "+", proceeds: "+", expenses: "−", savings: "−", transfer: "⇄ " };
    const amount = formatPeso(Math.abs(Number(transaction.Amount) || 0));
    if (isBillRegistration(transaction)) return Number(transaction.Amount) > 0 ? amount + "/month" : "Variable";
    return (prefix[type] || "") + amount;
}

// --- Transaction details dialog ---
let transactionDetailsButton = null;

function showTransactionDetails(transaction, accounts) {
    const modal = document.getElementById("transactionDetailsModal");
    const target = document.getElementById("transactionDetailsBody");
    if (!modal || !target) return;

    target.replaceChildren();
    for (const column of TRANSACTION_COLUMNS) {
        if (!column.value) continue;
        if (column.className === "cell-amount" && ["Withdrawal", "Deposit"].includes(transaction.Category) && transaction.Purpose) {
            const method = document.createElement("div");
            method.className = "transaction-detail-row";
            method.append(createTextElement("strong", "Method"), createTextElement("span", transaction.Purpose));
            target.appendChild(method);
        }
        const detailRow = document.createElement("div");
        detailRow.className = "transaction-detail-row";
        const heading = createTextElement("strong", column.label);
        const content = createTextElement("span", column.value(transaction, accounts));
        if (column.className === "cell-amount") content.className = `transaction-${transactionDisplayType(transaction)}`;
        detailRow.append(heading, content);
        target.appendChild(detailRow);
    }
    showDialog(modal);
    target.scrollTop = 0;
    document.getElementById("closeTransactionDetails").focus();
}

function createTransactionActionButton(transaction, accounts) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "transaction-view-button";
    button.textContent = "View details";
    button.addEventListener("click", () => {
        transactionDetailsButton = button;
        showTransactionDetails(transaction, accounts);
    });
    return button;
}

function setupTransactionTable(tableBody) {
    const header = tableBody.closest("table").createTHead().insertRow();
    for (const column of TRANSACTION_COLUMNS) {
        const heading = createTextElement("th", column.label, column.className === "cell-amount" ? "cell-amount" : "");
        heading.scope = "col";
        header.append(heading);
    }

    const modal = document.getElementById("transactionDetailsModal");
    if (!modal) return;

    function closeDetails() {
        closeDialog(modal, transactionDetailsButton);
        transactionDetailsButton = null;
    }

    ["closeTransactionDetails", "dismissTransactionDetails"].forEach(id => {
        const button = document.getElementById(id);
        if (button) button.addEventListener("click", closeDetails);
    });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.hidden) closeDetails();
    });
}

// Use the local calendar day for HTML date inputs.
function localDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return [year, month, day].join("-");
}

function getTodayDate() {
    return localDateKey(new Date());
}

// Registration and User Profile use the same calendar date for age.
function profileAge(birthday, today = getTodayDate()) {
    if (!birthday || !isValidDateInput(birthday) || birthday > today) return "";
    const years = Number(today.slice(0, 4)) - Number(birthday.slice(0, 4));
    return years - (today.slice(5) < birthday.slice(5) ? 1 : 0);
}

function getWeekStart(dateKey) {
    const date = new Date(dateKey + "T00:00:00");
    date.setDate(date.getDate() - (date.getDay() + 6) % 7);
    return localDateKey(date);
}

// Calendar and Monthly Bills | Read the signed-in user's rows in a stable order.
async function loadUserRows(userId, table, columns, primaryKey, filterColumn, filterValue) {
    const rows = [];
    const pageSize = 500;
    while (true) {
        let query = db.from(table).select(columns, { count: "exact" }).eq("UserID", userId);
        if (filterColumn) query = query.eq(filterColumn, filterValue);
        const { data, error, count } = await query.order(primaryKey)
            .range(rows.length, rows.length + pageSize - 1);
        if (error) throw error;
        rows.push(...data);
        if (!data.length || rows.length >= count) return rows;
    }
}

// Keep the calendar, loan cards and payment dialogs on the same set of terms.
async function loadLoanData(userId) {
    const [loans, schedules, payments] = await Promise.all([
        loadUserRows(
            userId,
            "Loans",
            "LoanID,Name,Vendor,Category,OriginalAmount,MonthlyAmount,MonthlyRequired,Status,ClosedDate,ClosingReason," +
                "LoanSource,TotalPayable,PreviouslyPaid,MonthsCompleted,DurationMonths,NetProceeds,InterestRate,TotalFees",
            "LoanID"
        ),
        loadUserRows(userId, "LoanPaymentSchedules", "ScheduleID,LoanID,PeriodNumber,DueDate,AmountDue", "ScheduleID"),
        loadUserRows(userId, "LoanPayments", "PaymentID,LoanID,ScheduleID,Amount,PaymentDate", "PaymentID")
    ]);
    const completed = new Map(loans.map(loan => [loan.LoanID, loan.MonthsCompleted || 0]));
    for (const schedule of schedules) {
        schedule.completedBeforeImport = schedule.PeriodNumber <= completed.get(schedule.LoanID);
    }
    return { loans, schedules, payments };
}

function loadMonthlyBills(userId) {
    return loadUserRows(userId, "MonthlyBills", "BillID,Name,Date,Category,Amount,Vendor,Notes,Status,ClosedDate,ClosingReason", "BillID");
}

async function loadMonthlyBillPayments(userId) {
    const rows = await loadUserRows(
        userId,
        "MonthlyBillPayments",
        "TransactionID,BillID,DueDate,PaymentDate,Amount",
        "TransactionID"
    );
    return new Map(rows.map(row => [row.BillID + ":" + row.DueDate, row]));
}

// Date is the first due date. Always use its original day after a shorter month.
function monthlyBillDueDate(firstDue, month) {
    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const lastDay = new Date(year, monthIndex + 1, 0).getDate();
    const day = Math.min(Number(firstDue.slice(8, 10)), lastDay);
    const due = new Date(year, monthIndex, day);
    return localDateKey(due) < firstDue ? null : due;
}

// Check the calendar date only. Each form decides whether to allow future dates.
function isValidDateInput(value) {
    const parts = value.split("-").map(Number);
    if (parts.length !== 3 || !parts.every(Number.isInteger)) return false;

    const [year, month, day] = parts;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (!Number.isFinite(date.getTime())) return false;

    // JavaScript can roll an impossible date into the next month.
    return date.toISOString().slice(0, 10) === value;
}

// Give each new submission an ID so retries can reuse the same operation.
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

// --- Load transactions into the table ---

// Shows one row with a message, like "No transactions yet."
function showTableMessage(tableBody, text) {
    tableBody.replaceChildren();
    const row = tableBody.insertRow();
    const cell = row.insertCell();
    cell.colSpan = TRANSACTION_COLUMNS.length;
    cell.className = "empty-state";
    cell.textContent = text;
}

function renderTransactionRows(tableBody, transactions, accounts, emptyMessage) {
    if (transactions.length === 0) {
        showTableMessage(tableBody, emptyMessage);
        return;
    }

    tableBody.replaceChildren();

    transactions.forEach(transaction => {
        const row = tableBody.insertRow();
        for (const column of TRANSACTION_COLUMNS) {
            const cell = row.insertCell();
            cell.className = column.className;
            cell.dataset.label = column.label;
            if (!column.value) {
                cell.appendChild(createTransactionActionButton(transaction, accounts));
                continue;
            }
            cell.textContent = column.value(transaction, accounts);
            if (column.className === "cell-amount") {
                cell.classList.add(`transaction-${transactionDisplayType(transaction)}`);
            }
        }
    });
}

// Recent transactions shows the full history count regardless of the summary period.
function updateRecordCount(count) {
    const recordSummary = document.getElementById("recordSummary");

    if (recordSummary) {
        recordSummary.textContent =
            count === 1 ? "1 transaction recorded" : `${count} transactions recorded`;
    }
}

// Sort by the exact time saved before pagination, even for backdated entries.
async function loadTransactionHistory(userId) {
    const fetchPage = offset =>
        db
            .from("Transactions")
            .select("*,Loan:Loans(Name,Vendor,Category),Schedule:LoanPaymentSchedules(DueDate),BillPayment:MonthlyBillPayments(DueDate)")
            .eq("UserID", userId)
            .order("created_at", { ascending: false, nullsFirst: false })
            .order("TransactionID", { ascending: false })
            .range(offset, offset + TRANSACTION_FETCH_PAGE_SIZE - 1);
    const [transactionResult, accountResult] = await Promise.all([
        fetchPage(0),
        db.from("BankAccounts").select("BankAccountID,Name,Vendor").eq("UserID", userId)
    ]);
    if (transactionResult.error) throw transactionResult.error;
    if (accountResult.error) throw accountResult.error;

    const transactions = transactionResult.data || [];
    let batchSize = transactions.length;

    // A full batch may mean there is another page of records.
    while (batchSize === TRANSACTION_FETCH_PAGE_SIZE) {
        const { data, error } = await fetchPage(transactions.length);
        if (error) throw error;
        const batch = data || [];
        transactions.push(...batch);
        batchSize = batch.length;
    }

    return {
        transactions,
        cashAccountId: accountResult.data?.find(isCashAccount)?.BankAccountID,
        accounts: new Map((accountResult.data || []).map(account => [account.BankAccountID, account.Name]))
    };
}

// userId = the logged-in user's id (only their own records are shown)
async function loadTransactions(tableBody, userId) {
    const { transactions: data, accounts } = await loadTransactionHistory(userId);

    updateRecordCount(data.length);
    renderTransactionRows(
        tableBody,
        data.slice(0, DASHBOARD_TRANSACTION_LIMIT),
        accounts,
        'No transactions yet. Click "Add transaction" to record your first one.'
    );
    return data;
}

// The balance comes from bank accounts, independent of transaction filters.
async function loadDashboardBalance(userId) {
    const totalBalance = document.getElementById("totalBalance");
    if (!totalBalance) return;

    const { data: accounts, error } = await db.from("BankAccounts").select("Balance").eq("UserID", userId);
    if (error) throw error;

    const balance = accounts.reduce(function (sum, account) {
        return sum + (Number(account.Balance) || 0);
    }, 0);
    totalBalance.textContent = formatPeso(balance);
}

// --- User info (welcome message, avatar, today's date) ---
function showUserInfo(user) {
    const todayLabel = document.getElementById("todayLabel");

    setupUserProfile(user);

    if (todayLabel) {
        todayLabel.textContent = new Intl.DateTimeFormat("en-PH", {
            weekday: "long",
            month: "long",
            day: "numeric"
        }).format(new Date());
    }
}

// --- Summary cards ---
// Keep the normal font size unless the full amount needs more room.
function setupSummaryAmounts() {
    if (!document.querySelector(".summary-grid, .loan-summary-grid, .transaction-chart")) return;

    const amounts = document.querySelectorAll(".overview-balance strong, .summary-value, .loan-metric strong");
    const text = document.createRange();

    function fitAmounts() {
        amounts.forEach(function (amount) {
            amount.style.fontSize = "";
        });

        // Measure the text separately so fractional card widths are preserved.
        const sizes = Array.from(amounts, function (amount) {
            text.selectNodeContents(amount);
            const textWidth = text.getBoundingClientRect().width;
            const width = amount.getBoundingClientRect().width;
            if (!width || textWidth <= width) return "";

            const size = parseFloat(getComputedStyle(amount).fontSize);
            return size * (width - 1) / textWidth + "px";
        });

        amounts.forEach(function (amount, index) {
            amount.style.fontSize = sizes[index];
        });
    }

    // Totals can change after loading, recording a payment or switching months.
    const observer = new MutationObserver(fitAmounts);
    amounts.forEach(function (amount) {
        observer.observe(amount, { childList: true });
    });
    window.addEventListener("resize", fitAmounts);
    document.fonts.ready.then(fitAmounts);
}

document.addEventListener("DOMContentLoaded", setupSummaryAmounts);

// --- Sidebar (slide-in menu on narrow screens) ---
function setupSidebar() {
    const sidebar = document.getElementById("sidebar");
    const openButton = document.getElementById("openSidebar");
    const closeButton = document.getElementById("closeSidebar");
    const backdrop = document.getElementById("sidebarBackdrop");

    if (!sidebar || !openButton || !closeButton || !backdrop) return;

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

    // Reset the menu when the permanent sidebar takes over.
    const menuObserver = new ResizeObserver(function () {
        if (!openButton.offsetWidth && sidebar.classList.contains("open")) closeSidebar();
    });
    menuObserver.observe(openButton);
}

// --- Log out ---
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

// --- Transfer validation and save errors ---

// Checks the transaction form.
// Returns { fieldId, title, message } or null.
function validateTransaction(transaction) {
    const requiredFields = [
        { fieldId: "transactionDate", value: transaction.date, name: "date" },
        { fieldId: "sender", value: transaction.sender, name: "sender" },
        { fieldId: "receiver", value: transaction.receiver, name: "receiver" },
        { fieldId: "amount", value: transaction.amount, name: "amount" },
        { fieldId: "transactionType", value: transaction.type, name: "transaction type" },
        { fieldId: "purpose", value: transaction.purpose, name: "purpose" }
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
            message:
                "Your account cannot record transactions yet. Apply the transaction migrations and check the Supabase RPC permissions."
        };
    }

    return (
        getCommonProblem(error) ?? {
            fieldId: null,
            title: "Transaction not saved",
            message: error?.message || "Something went wrong. Try again."
        }
    );
}

// Check again before saving, since a session can expire while a form is open.
async function confirmTransactionSession(userId) {
    const { data, error } = await db.auth.getUser();
    if (!error && data.user && data.user.id === userId) return true;

    await showMessage(
        "warning",
        "Session expired",
        "Your login session has ended. Log in again to continue."
    );
    window.location.replace("../Login/Login.html");
    return false;
}

// --- Dashboard and Transactions | Add transaction forms ---
function setupTransactionModal(userId, openLoanPayment, refreshAfterSave) {
    // Bank transfer controls
    const modal = document.getElementById("transactionModal");
    const form = document.getElementById("transactionForm");
    const openButton = document.getElementById("addTransactionBtn");
    const closeButton = document.getElementById("closeTransactionModal");
    const cancelButton = document.getElementById("cancelTransaction");
    const saveButton = document.getElementById("saveTransactionBtn");
    const dateInput = document.getElementById("transactionDate");
    const todayToggle = document.getElementById("todayDateToggle");
    const dateHint = document.getElementById("dateHint");

    // Transaction type and account choices
    const typeModal = document.getElementById("transactionTypeModal");
    const typeForm = document.getElementById("transactionTypeForm");
    const typeChoice = document.getElementById("transactionTypeChoice");
    const transactionType = document.getElementById("transactionType");
    const senderSelect = document.getElementById("sender");
    const receiverSelect = document.getElementById("receiver");

    // Payroll controls
    const payrollModal = document.getElementById("payrollModal");
    const payrollForm = document.getElementById("payrollForm");
    const payrollBank = document.getElementById("payrollBank");
    const payrollCutoff = document.getElementById("payrollCutoff");
    const payrollAmount = document.getElementById("payrollAmount");
    const payrollSaveButton = document.getElementById("savePayroll");

    // Expense controls
    const expensesModal = document.getElementById("expensesModal");
    const expensesForm = document.getElementById("expensesForm");
    const expenseAmount = document.getElementById("expenseAmount");
    const expenseDate = document.getElementById("expenseDate");
    const dailyExpensesToggle = document.getElementById("dailyExpensesToggle");
    const expenseCategory = document.getElementById("expenseCategory");
    const expenseName = document.getElementById("expenseName");
    const expensePaymentSourceToggle = document.getElementById("expensePaymentSourceToggle");
    const expenseBankGroup = document.getElementById("expenseBankGroup");
    const expenseBank = document.getElementById("expenseBank");
    const expenseNotes = document.getElementById("expenseNotes");
    const expenseSaveButton = document.getElementById("saveExpenses");

    // Skip the setup if any required field or button is missing.
    const transferControls = [
        modal,
        form,
        openButton,
        closeButton,
        cancelButton,
        saveButton,
        dateInput,
        todayToggle,
        dateHint
    ];
    const typeControls = [typeModal, typeForm, typeChoice, transactionType, senderSelect, receiverSelect];
    const payrollControls = [
        payrollModal,
        payrollForm,
        payrollBank,
        payrollCutoff,
        payrollAmount,
        payrollSaveButton
    ];
    const expenseControls = [
        expensesModal,
        expensesForm,
        expenseAmount,
        expenseDate,
        dailyExpensesToggle,
        expenseCategory,
        expenseName,
        expensePaymentSourceToggle,
        expenseBankGroup,
        expenseBank,
        expenseNotes,
        expenseSaveButton
    ];

    for (const group of [transferControls, typeControls, payrollControls, expenseControls]) {
        if (group.includes(null)) return;
    }
    if (typeof openLoanPayment !== "function") return;

    const getPayrollCutoff = setupSearchableDropdown(payrollCutoff, [
        { label: "Payroll cutoff", items: ["1st", "2nd"] }
    ]);
    const getExpenseCategory = setupSearchableDropdown(expenseCategory, [expenseCategories]);

    // Each form keeps its own account options and retry ID.
    let transferAccounts = [];
    let payrollAccounts = [];
    let expenseAccounts = [];
    let transferOperationId = "";
    let payrollOperationId = "";
    let expenseOperationId = "";

    // Bank and e-wallet dropdowns
    async function getRegisteredAccounts() {
        const { data: accounts, error } = await db
            .from("BankAccounts")
            .select("BankAccountID,Name,Vendor")
            .eq("UserID", userId)
            .order("Name");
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

    function updateDateField() {
        updateDateInput(todayToggle, dateInput, dateHint, "Pick the date of the transaction.");
    }

    // Transfer form and date selection
    async function openBankTransfer() {
        form.reset();
        transferOperationId = createOperationId();
        document.getElementById("transactionModalTitle").textContent = "Bank Transfer";
        transactionType.value = "Bank Transfer";
        transactionType.disabled = true;
        setBankSelectLoading(senderSelect);
        setBankSelectLoading(receiverSelect);
        updateDateField();
        showDialog(modal);
        try {
            transferAccounts = (await getRegisteredAccounts()).filter(account => !isCashAccount(account));
            if (transferAccounts.length < 2) {
                closeModal();
                await showMessage("info", "Two accounts required",
                    "Choose two registered banks or e-wallets for a transfer. For cash, use Withdraw/Deposit in Add Transaction.");
                return;
            }
            populateBankSelect(senderSelect, transferAccounts, "Select a sender bank");
            populateBankSelect(receiverSelect, transferAccounts, "Select a receiver bank");
            senderSelect.focus();
        } catch (error) {
            logError("LOAD BANK TRANSFER OPTIONS", error);
            await showMessage("error", "Banks could not be loaded", "Refresh the page and try again.");
        }
    }

    function closeModal() {
        closeDialog(modal, openButton);
    }

    // Payroll form
    async function openPayroll() {
        payrollForm.reset();
        payrollOperationId = createOperationId();
        document.getElementById("payrollDate").value = getTodayDate();
        setBankSelectLoading(payrollBank);
        showDialog(payrollModal);
        try {
            payrollAccounts = await getRegisteredAccounts();
            populateBankSelect(payrollBank, payrollAccounts, "Select a destination bank");
            if (payrollAccounts.length) payrollCutoff.focus();
            else payrollBank.focus();
        } catch (error) {
            logError("LOAD PAYROLL BANK OPTIONS", error);
            await showMessage("error", "Banks could not be loaded", "Refresh the page and try again.");
        }
    }

    // Expense category, date and payment source
    function updateDailyExpensesMode() {
        const enabled = dailyExpensesToggle.checked;
        document.getElementById("dailyExpensesState").textContent = enabled ? "On" : "Off";
        expenseCategory.disabled = enabled;
        expenseDate.disabled = enabled;

        if (enabled) {
            expenseCategory.value = "Daily Expenses";
            expenseDate.value = getTodayDate();
        } else {
            expenseCategory.value = "";
        }
    }

    function updateExpensePaymentSource() {
        const enabled = expensePaymentSourceToggle.checked;
        document.getElementById("expensePaymentSourceState").textContent = enabled
            ? "Bank / E-Wallet"
            : "Cash";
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
        showDialog(expensesModal);
        try {
            expenseAccounts = (await getRegisteredAccounts()).filter(account => !isCashAccount(account));
            populateBankSelect(expenseBank, expenseAccounts, "Select a bank or e-wallet");
            updateExpensePaymentSource();
            expenseAmount.focus();
        } catch (error) {
            logError("LOAD EXPENSE PAYMENT OPTIONS", error);
            await showMessage("error", "Banks could not be loaded", "Refresh the page and try again.");
        }
    }

    function closeExpenses() {
        closeDialog(expensesModal, openButton);
    }

    function closePayroll() {
        closeDialog(payrollModal, openButton);
    }

    function closeTypeModal() {
        closeDialog(typeModal, openButton);
    }

    // Open the chooser and connect the dialog buttons.
    openButton.addEventListener("click", function () {
        typeForm.reset();
        showDialog(typeModal);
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
        if (event.key !== "Escape" || isMessageOpen()) return;
        if (!modal.hidden) closeModal();
        if (!typeModal.hidden) closeTypeModal();
        if (!payrollModal.hidden) closePayroll();
        if (!expensesModal.hidden) closeExpenses();
    });
    document.getElementById("closePayrollModal").addEventListener("click", closePayroll);
    document.getElementById("cancelPayroll").addEventListener("click", closePayroll);
    document.getElementById("closeExpensesModal").addEventListener("click", closeExpenses);
    document.getElementById("cancelExpenses").addEventListener("click", closeExpenses);
    dailyExpensesToggle.addEventListener("change", updateDailyExpensesMode);
    expensePaymentSourceToggle.addEventListener("change", updateExpensePaymentSource);

    // --- Bank transfer ---
    async function saveTransfer(event) {
        event.preventDefault();

        // Step 1. Read the form
        const transaction = {
            date: dateInput.value,
            sender:
                transferAccounts.find(account => account.BankAccountID === senderSelect.value)?.Name || "",
            receiver:
                transferAccounts.find(account => account.BankAccountID === receiverSelect.value)?.Name ||
                "",
            amount: getValue("amount"),
            type: getValue("transactionType"),
            purpose: getValue("purpose")
        };

        // Step 2. Check the form
        const problem = validateTransaction(transaction);

        if (problem) {
            await showFormProblem(problem, "warning");
            return;
        }

        setButtonLoading(saveButton, true, "Saving...");

        try {
            // Step 3. Make sure the user is still logged in
            const sessionIsValid = await confirmTransactionSession(userId);
            if (!sessionIsValid) return;

            // Step 4. Save to Supabase
            // Each p_ argument matches a parameter of the database function.
            const { error } = await db.rpc("record_bank_transfer", {
                p_source_account_id: senderSelect.value,
                p_destination_account_id: receiverSelect.value,
                p_amount: Number(transaction.amount),
                p_date: transaction.date,
                p_purpose: transaction.purpose,
                p_operation_id: transferOperationId
            });

            if (error) throw error;

            // Step 5. Close the modal and refresh the table
            setButtonLoading(saveButton, false);
            closeModal();

            // Refresh in the background while the confirmation is visible.
            refreshAfterSave().catch(function (loadError) {
                logError("REFRESH DASHBOARD", loadError);
            });

            await showMessage(
                "success",
                "Transaction saved",
                "Your transaction was added to your records."
            );
        } catch (error) {
            logError("SAVE TRANSACTION", error);

            setButtonLoading(saveButton, false);
            await showFormProblem(getSaveProblem(error));
        }
    }

    // --- Payroll deposit ---
    async function savePayroll(event) {
        event.preventDefault();
        const account = payrollAccounts.find(item => item.BankAccountID === payrollBank.value);
        const amount = Number(payrollAmount.value);
        const payrollDate = document.getElementById("payrollDate").value;
        const cutoff = getPayrollCutoff();
        const validDate = isValidDateInput(payrollDate) && payrollDate <= getTodayDate();
        if (!account) {
            await showFormProblem(
                {
                    fieldId: "payrollBank",
                    title: "Bank required",
                    message: "Select a registered bank or e-wallet for this payroll deposit."
                },
                "warning"
            );
            return;
        }
        if (!validDate) {
            await showFormProblem(
                {
                    fieldId: "payrollDate",
                    title: "Invalid payroll date",
                    message: "Choose a valid payroll date that is today or earlier."
                },
                "warning"
            );
            return;
        }
        const amountCents = toCents(amount);
        if (!Number.isFinite(amount) || amountCents <= 0 || hasExtraDecimals(amount)) {
            await showFormProblem(
                {
                    fieldId: "payrollAmount",
                    title: "Invalid amount",
                    message: "Enter an amount greater than zero with no more than two decimal places."
                },
                "warning"
            );
            return;
        }

        if (!cutoff) {
            await showFormProblem(
                {
                    fieldId: "payrollCutoff",
                    title: "Payroll cutoff required",
                    message: "Select the 1st or 2nd cutoff for this deposit."
                },
                "warning"
            );
            return;
        }

        setButtonLoading(payrollSaveButton, true, "Saving...");
        try {
            const sessionIsValid = await confirmTransactionSession(userId);
            if (!sessionIsValid) return;

            const { error } = await db.rpc("record_payroll_transaction", {
                p_bank_account_id: account.BankAccountID,
                p_amount: amount,
                p_date: payrollDate,
                p_payroll: cutoff,
                p_operation_id: payrollOperationId
            });
            if (error) throw error;

            setButtonLoading(payrollSaveButton, false);
            closePayroll();
            refreshAfterSave().catch(function (loadError) {
                logError("REFRESH DASHBOARD AFTER PAYROLL", loadError);
            });
            await showMessage(
                "success",
                "Payroll saved",
                "Your payroll deposit and account balance have been updated."
            );
        } catch (error) {
            logError("SAVE PAYROLL", error);
            setButtonLoading(payrollSaveButton, false);
            await showFormProblem(getSaveProblem(error));
        }
    }

    // --- Cash or bank expense ---
    async function saveExpense(event) {
        event.preventDefault();

        const category = dailyExpensesToggle.checked ? "Daily Expenses" : getExpenseCategory();
        const selectedDate = dailyExpensesToggle.checked ? getTodayDate() : expenseDate.value;
        const expenseTitle = expenseName.value.trim();
        const paymentSource = expensePaymentSourceToggle.checked ? "Bank / E-Wallet" : "Cash";
        const bankAccount = expensePaymentSourceToggle.checked
            ? expenseAccounts.find(account => account.BankAccountID === expenseBank.value)
            : null;
        const amount = Number(expenseAmount.value);
        const amountCents = toCents(amount);
        const dateIsValid = isValidDateInput(selectedDate);

        if (!Number.isFinite(amount) || amountCents <= 0 || hasExtraDecimals(amount)) {
            await showFormProblem(
                {
                    fieldId: "expenseAmount",
                    title: "Invalid amount",
                    message: "Enter an amount greater than zero with no more than two decimal places."
                },
                "warning"
            );
            return;
        }
        if (!category) {
            await showFormProblem(
                {
                    fieldId: "expenseCategory",
                    title: "Category required",
                    message: "Select a category for this expense."
                },
                "warning"
            );
            return;
        }
        if (!expenseTitle) {
            await showFormProblem(
                {
                    fieldId: "expenseName",
                    title: "Expense name required",
                    message: "Describe what this expense was for."
                },
                "warning"
            );
            return;
        }
        if (!dateIsValid) {
            await showFormProblem(
                {
                    fieldId: "expenseDate",
                    title: "Invalid date",
                    message: "Select a valid expense date."
                },
                "warning"
            );
            return;
        }
        if (expensePaymentSourceToggle.checked && !bankAccount) {
            await showFormProblem(
                {
                    fieldId: "expenseBank",
                    title: "Bank required",
                    message: "Select a registered bank or e-wallet for this expense."
                },
                "warning"
            );
            return;
        }

        setButtonLoading(expenseSaveButton, true, "Saving...");
        try {
            const sessionIsValid = await confirmTransactionSession(userId);
            if (!sessionIsValid) return;

            const { error } = await db.rpc("record_expense_transaction", {
                p_amount: amountCents / 100,
                p_date: selectedDate,
                p_category: category,
                p_expense_name: expenseTitle,
                p_payment_source: paymentSource,
                p_bank_account_id: bankAccount ? bankAccount.BankAccountID : null,
                p_notes: expenseNotes.value.trim() || null,
                p_operation_id: expenseOperationId
            });
            if (error) throw error;

            setButtonLoading(expenseSaveButton, false);
            closeExpenses();

            // Wait for the refresh so the message can report a refresh failure.
            let refreshed = true;
            try {
                await refreshAfterSave();
            } catch (refreshError) {
                refreshed = false;
                logError("REFRESH DASHBOARD AFTER EXPENSE", refreshError);
            }
            await showMessage(
                "success",
                "Expense saved",
                refreshed
                    ? "Your expense and payment source have been recorded."
                    : "Your expense was saved, but the dashboard could not refresh. Refresh the page to reload it."
            );
        } catch (error) {
            logError("SAVE EXPENSE", error);
            setButtonLoading(expenseSaveButton, false);
            await showFormProblem(getSaveProblem(error));
        }
    }

    // Each form validates its own fields before saving.
    form.addEventListener("submit", saveTransfer);
    payrollForm.addEventListener("submit", savePayroll);
    expensesForm.addEventListener("submit", saveExpense);
}

// --- Loan payments on Dashboard, Transactions and Loans ---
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
    let lockedLoanId = null;
    let request = 0;
    let paying = false;
    const archive = document.getElementById("archiveItem");
    const historyButton = document.getElementById("loanHistory");
    const loanHint = createTextElement("p", "", "field-hint locked-loan-hint");
    loanHint.hidden = true;
    loanSelect.after(loanHint);

    // For older loans, check for a schedule when the monthly flag is missing.
    function hasMonthlySchedule(loan) {
        return (
            loan.MonthlyRequired === true ||
            (loan.MonthlyRequired == null && schedules.some(schedule => schedule.LoanID === loan.LoanID))
        );
    }

    function selectedLoan() {
        return loans.find(loan => loan.LoanID === loanSelect.value) || null;
    }

    function selectedSchedule() {
        return schedules.find(schedule => schedule.ScheduleID === monthSelect.value) || null;
    }

    function updatePaymentDate() {
        updateDateInput(todayToggle, dateInput, dateHint, "Pick the actual date of this payment.");
    }

    // Account and loan options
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
            const monthlyText =
                Number.isFinite(monthlyAmount) && monthlyAmount > 0
                    ? `${formatPeso(monthlyAmount)}/month`
                    : "No fixed monthly amount";
            option.textContent = `${loan.Name} – ${monthlyText}`;
            option.disabled = loan.Status !== "active" || loanRemainingCents(loan, payments) <= 0;
            loanSelect.appendChild(option);
        });
        loanSelect.disabled = loans.length === 0;
        if (selectedId && loans.some(loan => loan.LoanID === selectedId)) {
            loanSelect.value = selectedId;
        }
    }

    // Select the requested installment or the earliest one with an unpaid balance.
    function populateMonths(loan, requestedScheduleId) {
        monthSelect.replaceChildren();
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "Select a month";
        monthSelect.appendChild(placeholder);
        const loanSchedules = schedules
            .filter(schedule => schedule.LoanID === loan.LoanID)
            .sort((a, b) => a.DueDate.localeCompare(b.DueDate));
        loanSchedules.forEach(schedule => {
            const remaining = scheduleRemainingCents(schedule, payments);
            const option = document.createElement("option");
            option.value = schedule.ScheduleID;
            const dueDate = new Date(`${schedule.DueDate}T00:00:00`);
            const label = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric" }).format(
                dueDate
            );
            const due = formatDate(schedule.DueDate);
            option.textContent = lockedLoanId
                ? due + (remaining === 0 ? " (Paid)" : "")
                : `${label} – due ${due} – remaining ${formatPeso(remaining / 100)}${remaining === 0 ? " (Paid)" : ""}`;
            option.disabled = remaining === 0;
            monthSelect.appendChild(option);
        });

        if (
            requestedScheduleId &&
            loanSchedules.some(
                schedule =>
                    schedule.ScheduleID === requestedScheduleId &&
                    scheduleRemainingCents(schedule, payments) > 0
            )
        ) {
            monthSelect.value = requestedScheduleId;
        } else {
            const firstAvailable = loanSchedules.find(
                schedule => scheduleRemainingCents(schedule, payments) > 0
            );
            if (firstAvailable) monthSelect.value = firstAvailable.ScheduleID;
        }
    }

    // Update manual and automatic amounts when the selected loan or month changes.
    function updatePaymentFields() {
        const loan = selectedLoan();
        const remainingLoan = loan ? loanRemainingCents(loan, payments) : 0;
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
        const remainingInstallment = schedule ? scheduleRemainingCents(schedule, payments) : 0;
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

    // Load the balances and schedules together before enabling payment.
    async function loadPaymentData(current) {
        const [data, banks] = await Promise.all([
            loadLoanData(userId),
            loadUserRows(userId, "BankAccounts", "BankAccountID,Name,Balance", "BankAccountID")
        ]);
        if (current !== request) return;
        ({ loans, schedules, payments } = data);
        accounts = banks.sort((a, b) => a.Name.localeCompare(b.Name));
        populateAccounts();

    }

    function close() {
        if (paying) return;
        request++;
        const focusTarget =
            document.getElementById("addTransactionBtn") ||
            document.getElementById("addLoanButton") ||
            document.querySelector('.calendar-day[aria-pressed="true"]');
        closeDialog(modal, focusTarget);
    }

    // Start a new payment and preselect any loan supplied by the Loans page.
    async function open(loanId, scheduleId) {
        form.reset();
        const current = ++request;
        lockedLoanId = loanId || null;
        loanSelect.disabled = true;
        loanHint.hidden = true;
        loanSelect.replaceChildren();
        if (archive) archive.hidden = true;
        if (historyButton) historyButton.disabled = true;
        paymentOperationId = createOperationId();
        todayToggle.checked = true;
        autoToggle.checked = false;
        dateInput.disabled = true;
        updatePaymentDate();
        monthGroup.hidden = false;
        showDialog(modal);
        submitButton.disabled = true;
        try {
            await loadPaymentData(current);
            if (current !== request) return;
            populateLoans(loanId || "");
            const loan = selectedLoan();
            if (lockedLoanId && (!loan || loan.Status !== "active" || loanRemainingCents(loan, payments) <= 0)) {
                throw new Error("This loan is no longer active.");
            }
            if (lockedLoanId) {
                loanSelect.replaceChildren(new Option(loan.Vendor, loan.LoanID, true, true));
                loanSelect.disabled = true;
                loanHint.textContent = loan.Name;
                loanHint.hidden = false;
            }
            if (historyButton && lockedLoanId) {
                historyButton.disabled = false;
                historyButton.onclick = () => {
                    if (!paying) openPaymentHistory(userId, "loan", loan, schedules);
                };
            }
            if (archive && lockedLoanId) {
                archive.hidden = false;
                archive.onclick = () => requestArchive("loan", loan.LoanID, loan.Name, userId, close, afterPayment);
            }
            autoToggle.checked = Boolean(loan && hasMonthlySchedule(loan));
            if (loan && hasMonthlySchedule(loan)) populateMonths(loan, scheduleId);
            updatePaymentFields();
            adjustmentInput.value = formatPeso(0);
            submitButton.disabled = false;
            form.querySelector(".form-body").scrollTop = 0;
            (lockedLoanId ? accountSelect : loanSelect).focus({ preventScroll: true });
        } catch (error) {
            if (current !== request) return;
            logError("LOAD LOAN PAYMENT OPTIONS", error);
            close();
            await showMessage(
                "error",
                "Unable to load payment options",
                error.message || "Refresh the page and try again."
            );
        }
    }

    // Payment form controls
    document.getElementById("closeLoanPayment").addEventListener("click", close);
    document.getElementById("cancelLoanPayment")?.addEventListener("click", close);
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
        if (event.key === "Escape" && !modal.hidden && !isMessageOpen() && !document.querySelector("dialog[open]")) close();
    });

    // Validate the payment date, account, loan and payment limits in order.
    form.addEventListener("submit", async function (event) {
        event.preventDefault();
        if (submitButton.disabled || paying) return;
        const loan = selectedLoan();
        const schedule = loan && hasMonthlySchedule(loan) ? selectedSchedule() : null;
        const account = accounts.find(item => item.BankAccountID === accountSelect.value);
        const amount = Number(amountInput.value);
        const amountCents = toCents(amount);
        const paymentDate = dateInput.value;
        const validDate = isValidDateInput(paymentDate);

        if (!validDate || (todayToggle.checked && paymentDate !== getTodayDate())) {
            await showFormProblem(
                {
                    fieldId: "loanPaymentDate",
                    title: "Invalid payment date",
                    message: "Choose a valid payment date."
                },
                "warning"
            );
            return;
        }
        if (!account) {
            await showFormProblem(
                {
                    fieldId: "payInAccount",
                    title: "Payment account required",
                    message: "Select one of your bank or e-wallet accounts."
                },
                "warning"
            );
            return;
        }
        if (!loan || (lockedLoanId && loan.LoanID !== lockedLoanId) || loan.Status !== "active" || loanRemainingCents(loan, payments) <= 0) {
            await showFormProblem(
                {
                    fieldId: "paymentLoanSelect",
                    title: "Loan unavailable",
                    message: "Select an active loan with a remaining balance."
                },
                "warning"
            );
            return;
        }
        if (hasMonthlySchedule(loan) && !schedule) {
            await showFormProblem(
                {
                    fieldId: "paymentMonthSelect",
                    title: "Payment month required",
                    message: "Select an unpaid or partially paid installment."
                },
                "warning"
            );
            return;
        }
        if (!Number.isFinite(amount) || amountCents <= 0 || hasExtraDecimals(amount)) {
            await showFormProblem(
                {
                    fieldId: "loanPaymentAmount",
                    title: "Invalid amount",
                    message: "Enter an amount greater than zero with no more than two decimal places."
                },
                "warning"
            );
            return;
        }
        const limitCents = schedule
            ? Math.min(scheduleRemainingCents(schedule, payments), loanRemainingCents(loan, payments))
            : loanRemainingCents(loan, payments);
        if (amountCents > limitCents) {
            await showFormProblem(
                {
                    fieldId: "loanPaymentAmount",
                    title: "Amount exceeds the balance",
                    message: `The maximum payment for this selection is ${formatPeso(limitCents / 100)}.`
                },
                "warning"
            );
            return;
        }
        if (amountCents > toCents(account.Balance)) {
            await showFormProblem(
                {
                    fieldId: "payInAccount",
                    title: "Insufficient account balance",
                    message: "Choose an account with enough available funds."
                },
                "warning"
            );
            return;
        }

        // Save the payment, then refresh both the dialog and the page.
        paying = true;
        if (archive) archive.disabled = true;
        setButtonLoading(submitButton, true, "Processing...");
        try {
            const { data: authData, error: authError } = await db.auth.getUser();
            if (authError || authData.user?.id !== userId)
                throw new Error("Your login session changed. Please sign in again.");
            const { error } = await db.rpc("record_loan_payment", {
                p_loan_id: loan.LoanID,
                p_schedule_id: schedule ? schedule.ScheduleID : null,
                p_bank_account_id: account.BankAccountID,
                p_amount: amountCents / 100,
                p_payment_date: paymentDate,
                p_operation_id: paymentOperationId
            });
            if (error) throw error;

            paying = false;
            setButtonLoading(submitButton, false);
            close();
            let refreshed = true;
            try {
                if (typeof afterPayment === "function") await afterPayment();
            } catch (refreshError) {
                refreshed = false;
                logError("REFRESH AFTER LOAN PAYMENT", refreshError);
            }
            await showMessage(
                "success",
                "Payment recorded",
                refreshed
                    ? "Your loan payment, account balance, and transaction have been updated."
                    : "The payment was saved, but some page data could not refresh. Refresh the page to reload it."
            );
        } catch (error) {
            logError("RECORD LOAN PAYMENT", error);
            setButtonLoading(submitButton, false);
            await showMessage(
                "error",
                "Payment not recorded",
                error.message || "The payment could not be saved."
            );
        } finally {
            paying = false;
            if (archive) archive.disabled = false;
        }
    });

    return { open };
}
