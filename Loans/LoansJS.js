// iSave | Loans

// Round each fee and the full-term add-on interest in centavos, as the database does.
// Integer ratios also keep the paid share correct when the total does not divide evenly.
function calculateLoanTerms(amount, rate, months, completed, fees) {
    const principal = toCents(amount);
    function share(value, numerator, denominator) {
        const divisor = BigInt(denominator);
        return Number((BigInt(value) * BigInt(numerator) + divisor / 2n) / divisor);
    }

    const interest = share(principal, Math.round(rate * 10000) * months, 1000000);
    let upfront = 0;
    let financed = 0;
    for (const fee of Object.values(fees)) {
        const cents = fee.unit === "percent" ? share(principal, toCents(fee.value), 10000) : toCents(fee.value);
        if (cents < 1) return { error: "Each fee must be worth at least one centavo." };
        if (fee.mode === "upfront") upfront += cents;
        else financed += cents;
    }
    const net = principal - upfront;
    const total = principal + interest + financed;
    if (net <= 0) return { error: "Upfront fees must be less than the loan amount." };
    if (total > 99999999999999 || total < months) {
        return { error: "Check the total payable and number of months." };
    }
    const monthly = share(total, 1, months);
    const paid = share(total, completed, months);
    return { principal, interest, upfront, financed, net, total, monthly, paid, remaining: total - paid };
}

// --- Loan type selection ---
function setupAddLoanModal(userId, afterSave) {
    const openButton = document.getElementById("addLoanButton");
    const choice = document.getElementById("loanChoiceModal");
    const newButton = document.getElementById("addNewLoan");
    const existingButton = document.getElementById("addExistingLoan");
    const openNew = setupLoanForm("new", userId, openButton, afterSave);
    const openExisting = setupLoanForm("existing", userId, openButton, afterSave);

    function closeChoice() {
        closeDialog(choice, openButton);
    }

    openButton.addEventListener("click", () => {
        showDialog(choice);
        newButton.focus();
    });
    newButton.addEventListener("click", () => {
        closeDialog(choice);
        openNew();
    });
    existingButton.addEventListener("click", () => {
        closeDialog(choice);
        openExisting();
    });
    document.getElementById("closeLoanChoice").addEventListener("click", closeChoice);
    document.getElementById("cancelLoanChoice").addEventListener("click", closeChoice);
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && !choice.hidden && !isMessageOpen()) closeChoice();
    });
}

// A disabled row is excluded from both the preview and the save request.
function setupLoanFees(form) {
    const section = form.querySelector(".loan-fees");
    const template = document.getElementById("loanFeeTemplate");
    const labels = {
        processing: "Processing Fee",
        insurance: "Insurance Fee",
        stamps: "Documentary Stamps",
        other: "Other Fees"
    };
    const rows = [];
    for (const [key, label] of Object.entries(labels)) {
        const row = template.content.firstElementChild.cloneNode(true);
        const toggle = row.querySelector('input[type="checkbox"]');
        const amount = row.querySelector('input[type="number"]');
        const unit = row.querySelector(".fee-unit");
        const mode = row.querySelector(".fee-mode");
        row.querySelector("span").textContent = label;
        amount.setAttribute("aria-label", label + " amount");
        amount.max = "999999999999.99";
        unit.setAttribute("aria-label", label + " unit");
        mode.setAttribute("aria-label", label + " treatment");
        section.appendChild(row);
        rows.push({ key, toggle, amount, unit, mode });
    }

    return function readFees() {
        const fees = {};
        for (const { key, toggle, amount, unit, mode } of rows) {
            amount.required = toggle.checked;
            amount.disabled = unit.disabled = mode.disabled = !toggle.checked;
            if (toggle.checked) {
                fees[key] = { value: amount.valueAsNumber, unit: unit.value, mode: mode.value };
            }
        }
        return fees;
    };
}

// Both dialogs use separate forms, account lists, controls and operation IDs.
function setupLoanForm(source, userId, openButton, afterSave) {
    const existing = source === "existing";
    const kind = existing ? "Existing" : "New";
    const modal = document.getElementById(`add${kind}LoanModal`);
    const form = document.getElementById(`add${kind}LoanForm`);
    const saveButton = document.getElementById(`save${kind}LoanButton`);
    const field = name => document.getElementById(source + "Loan" + name);
    const nameInput = field("Name");
    const vendorInput = field("Vendor");
    const categoryInput = field("Category");
    const amountInput = field("Amount");
    const rateInput = field("InterestRate");
    const monthlyInput = field("MonthlyAmount");
    const dateInput = field("Date");
    const durationInput = field("Duration");
    const completedInput = field("Completed");
    const bankInput = field("Bank");
    const summary = form.querySelector(".loan-summary dl");
    const hint = form.querySelector(".loan-summary p");
    const readFees = setupLoanFees(form);
    let operationId = "";
    let saving = false;
    amountInput.max = "999999999999.99";
    rateInput.max = "99999999.9999";

    const getLoanVendor = setupSearchableDropdown(vendorInput, [
        traditionalBanks,
        {
            label: "Digital Lending & Financing",
            items: [
                "Home Credit",
                "Tala",
                "JuanHand",
                "BillEase",
                "Cashalo",
                "Atome",
                "Salmon",
                "ACOM",
                "AEON Credit",
                "Asialink",
                "Global Dominion",
                "Maya Personal Loan",
                "GLoan",
                "GCredit",
                "GGives",
                "SPayLater",
                "SLoan",
                "LazPayLater",
                "Grab PayLater",
                "Tonik",
                "Tiktok SPayLater"
            ]
        },
        { items: ["Other"] }
    ]);
    const getLoanCategory = setupSearchableDropdown(categoryInput, [
        {
            label: "Loan Categories",
            items: [
                "Personal Loan",
                "Salary Loan",
                "Housing Loan",
                "Auto Loan",
                "Motorcycle Loan",
                "Credit Card",
                "Buy Now, Pay Later",
                "Gadget Loan",
                "Appliance Loan",
                "Business Loan",
                "Emergency Loan",
                "Educational Loan",
                "Informal Loan",
                "Others"
            ]
        }
    ]);

    function updateSummary() {
        const fees = readFees();
        const months = durationInput.valueAsNumber;
        if (existing) completedInput.max = durationInput.value || "1200";
        const completed = existing ? completedInput.valueAsNumber : 0;
        const inputs = form.querySelectorAll('input[type="number"]:enabled:not([readonly])');
        monthlyInput.value = "";
        summary.replaceChildren();
        if (Array.from(inputs).some(input => !input.validity.valid)) {
            hint.textContent = "Enter the loan amount, interest rate, duration and any selected fees.";
            return null;
        }

        const terms = calculateLoanTerms(amountInput.valueAsNumber, rateInput.valueAsNumber, months, completed, fees);
        if (terms.error) {
            hint.textContent = terms.error;
            return null;
        }
        hint.textContent = "";
        function addRow(label, value, highlight = false) {
            const className = highlight ? "loan-balance" : "";
            summary.append(createTextElement("dt", label, className), createTextElement("dd", value, className));
        }
        const peso = cents => formatPeso(cents / 100);
        monthlyInput.value = (terms.monthly / 100).toFixed(2);
        addRow("Principal", peso(terms.principal));
        addRow("Upfront fees", peso(terms.upfront));
        addRow(existing ? "Original net proceeds" : "Amount to deposit", peso(terms.net), !existing);
        addRow("Total interest", peso(terms.interest));
        addRow("Fees added to repayment", peso(terms.financed));
        addRow("Total payable", peso(terms.total));
        addRow("Monthly amount", peso(terms.monthly));
        if (existing) {
            addRow("Previously paid", peso(terms.paid));
            addRow("Months remaining", String(months - completed));
            addRow("Remaining balance", peso(terms.remaining), true);
        }
        return fees;
    }

    function closeModal() {
        if (saving) return;
        operationId = "";
        closeDialog(modal, openButton);
    }

    async function open() {
        form.reset();
        dateInput.max = getTodayDate();
        const request = createOperationId();
        operationId = request;
        bankInput.disabled = true;
        bankInput.replaceChildren(new Option("Loading accounts...", ""));
        saveButton.disabled = true;
        updateSummary();
        showDialog(modal);
        form.querySelector(".form-body").scrollTop = 0;
        nameInput.focus();

        try {
            const banks = await loadUserRows(userId, "BankAccounts", "BankAccountID,Name", "BankAccountID");
            if (operationId !== request) return;
            const placeholder = existing ? "No account selected" : "Select an account";
            bankInput.replaceChildren(new Option(banks.length ? placeholder : "No registered accounts", ""));
            banks.sort((a, b) => a.Name.localeCompare(b.Name));
            for (const bank of banks) bankInput.add(new Option(bank.Name, bank.BankAccountID));
            bankInput.disabled = !banks.length;
            saveButton.disabled = !existing && !banks.length;
            if (saveButton.disabled) {
                await showMessage("warning", "No receiving account", "Register a bank or e-wallet in Banks first.");
            }
        } catch (error) {
            if (operationId !== request) return;
            logError("LOAD LOAN ACCOUNTS", error);
            bankInput.replaceChildren(new Option("Accounts unavailable", ""));
            saveButton.disabled = !existing;
            await showMessage("error", "Accounts unavailable", "Close and reopen the form to retry.");
        }
    }

    document.getElementById("closeAdd" + kind + "Loan").addEventListener("click", closeModal);
    document.getElementById("cancelAdd" + kind + "Loan").addEventListener("click", closeModal);
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && !modal.hidden && !isMessageOpen()) closeModal();
    });
    form.addEventListener("input", updateSummary);
    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (saving || saveButton.disabled || !operationId) return;
        const fees = updateSummary();
        const name = nameInput.value.trim();
        const vendor = getLoanVendor();
        const category = getLoanCategory();
        if (!name || !vendor || !category) {
            await showFormProblem({
                fieldId: !name ? nameInput.id : !vendor ? vendorInput.id : categoryInput.id,
                title: "Missing information",
                message: "Enter the loan name and select a vendor and category."
            }, "warning");
            return;
        }
        if (!form.reportValidity()) return;
        if (!fees) {
            await showMessage("warning", "Check loan terms", hint.textContent);
            return;
        }

        // Supabase recomputes the preview and saves the loan, schedules and any deposit together.
        const request = {
            p_name: name,
            p_vendor: vendor,
            p_category: category,
            p_original_amount: amountInput.valueAsNumber,
            p_interest_rate: rateInput.valueAsNumber,
            p_date_of_loan: dateInput.value,
            p_duration_months: durationInput.valueAsNumber,
            p_monthly_required: field("MonthlyRequired").value === "yes",
            p_source: source,
            p_bank_account_id: bankInput.value || null,
            p_months_completed: existing ? completedInput.valueAsNumber : 0,
            p_fees: fees,
            p_operation_id: operationId
        };
        saving = true;
        setButtonLoading(saveButton, true, "Saving...");
        try {
            const { data, error: authError } = await db.auth.getUser();
            if (authError || data.user?.id !== userId) throw new Error("Your session changed. Please sign in again.");
            const { error } = await db.rpc("create_loan_with_schedule", request);
            if (error) throw error;
        } catch (error) {
            logError("SAVE LOAN", error);
            await showMessage("error", "Loan not saved", error.message || "Check the loan details and try again.");
            return;
        } finally {
            saving = false;
            setButtonLoading(saveButton, false);
        }
        closeModal();
        let message = existing
            ? "Your existing loan was saved. Your bank balance has not changed."
            : "Your loan was saved and the net proceeds were deposited.";
        try {
            await afterSave();
        } catch (error) {
            logError("REFRESH AFTER LOAN SAVE", error);
            message = "Your loan was saved. Refresh the page to reload the list.";
        }
        await showMessage("success", "Loan saved", message);
    });
    return open;
}

// --- Loans page ---
async function setupLoansPage() {
    const loanCards = document.getElementById("loanCards");
    if (!loanCards) return;

    setupSidebar();
    setupLogout();

    const { data: sessionData, error: sessionError } = await db.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) {
        window.location.replace("../Login/Login.html");
        return;
    }

    const user = sessionData.session.user;
    showUserInfo(user);

    // The first day of next month is the exclusive end of the date range.
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);

    const monthLabel = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric" }).format(
        monthStart
    );
    document.getElementById("loanMonthLabel").textContent = monthLabel;
    document.getElementById("scheduleTitle").textContent = `Due Date for the Month of ${monthLabel}`;

    // Reload all three lists together when a loan or payment changes.
    let archived = false;
    let loans = [];
    let schedules = [];
    let payments = [];

    function money(value) {
        return formatPeso(Math.max(0, Number(value) || 0));
    }

    // Use the same set of active installments for the summary and the list.
    function hasActiveLoan(schedule) {
        const loan = loans.find(item => item.LoanID === schedule.LoanID);
        return loan && loan.Status === "active" && loanRemainingCents(loan, payments) > 0;
    }

    function isDueThisMonth(schedule) {
        return (
            hasActiveLoan(schedule) &&
            schedule.DueDate >= localDateKey(monthStart) &&
            schedule.DueDate < localDateKey(nextMonth)
        );
    }

    // Progress bars stay within 0 to 100 percent.
    function paidPercentage(paid, total) {
        if (total > 0) return Math.max(0, Math.min(100, (paid / total) * 100));
        return 0;
    }

    // Show how much of each installment has already been paid.
    function paymentStatus(schedule) {
        const remaining = scheduleRemainingCents(schedule, payments);
        if (remaining === 0) return "Paid";
        return remaining < toCents(schedule.AmountDue) ? "Partially paid" : "Unpaid";
    }

    // --- Monthly due dates and Pay buttons ---
    function renderDueSchedules() {
        const holder = document.getElementById("dueSchedules");
        holder.replaceChildren();
        const monthSchedules = schedules
            .filter(isDueThisMonth)
            .sort((a, b) => a.DueDate.localeCompare(b.DueDate));
        if (!monthSchedules.length) {
            const empty = createTextElement("p", "No payment schedules are due this month.", "loan-empty");
            holder.appendChild(empty);
            return;
        }
        for (const schedule of monthSchedules) {
            const loan = loans.find(item => item.LoanID === schedule.LoanID);
            if (!loan) continue;
            const remaining = scheduleRemainingCents(schedule, payments);
            const row = document.createElement("article");
            row.className = "due-schedule-row";
            const details = document.createElement("div");
            details.className = "due-schedule-details";
            const due = createTextElement("strong", formatDate(schedule.DueDate));
            const name = createTextElement("span", loan.Name, "due-loan-name");
            const vendor = createTextElement("small", `Vendor: ${loan.Vendor}`);
            details.append(due, name, vendor);
            const amount = document.createElement("div");
            amount.className = "due-schedule-amount";
            const value = createTextElement("strong", money(remaining / 100));
            const status = createTextElement("small", paymentStatus(schedule));
            amount.append(value, status);
            row.append(details, amount);
            if (remaining > 0 && loan.Status === "active" && loanRemainingCents(loan, payments) > 0) {
                const pay = document.createElement("button");
                pay.type = "button";
                pay.className = "button button-primary due-pay-button";
                pay.textContent = "Pay";
                pay.addEventListener("click", () => loanPayment.open(loan.LoanID, schedule.ScheduleID));
                row.appendChild(pay);
            }
            holder.appendChild(row);
        }
    }

    // --- Loan cards in alphabetical order ---
    function renderLoanCards() {
        loanCards.replaceChildren();
        const orderedLoans = loans.filter(loan => (loan.Status === "closed") === archived)
            .sort((a, b) => String(a.Name).localeCompare(String(b.Name)));
        const activeCount = loans.filter(
            loan => loan.Status === "active" && loanRemainingCents(loan, payments) > 0
        ).length;
        document.getElementById("loanListCount").textContent =
            `${orderedLoans.length} ${orderedLoans.length === 1 ? "loan" : "loans"}`;
        document.getElementById("activeLoanCount").textContent = activeCount + (activeCount === 1 ? " active loan" : " active loans");
        if (!orderedLoans.length) {
            const empty = createTextElement(
                "div",
                archived ? "No archived loans." : "No active loans. Add a loan to get started.",
                "loan-empty"
            );
            loanCards.appendChild(empty);
            return;
        }
        for (const loan of orderedLoans) {
            loanCards.appendChild(createLoanCard(loan));
        }
    }

    // Build a single card from the loan and its payment history.
    function createLoanCard(loan) {
        const originalCents = toCents(loan.OriginalAmount);
        const paidCents = loanPaidCents(loan, payments);
        const remainingCents = loanRemainingCents(loan, payments);
        const percent = paidPercentage(paidCents, loanPayableCents(loan));
        const card = document.createElement("article");
        card.className = "loan-card";
        const header = document.createElement("div");
        header.className = "loan-card-heading";
        const title = createTextElement("h4", loan.Name);
        const status = createTextElement(
            "span",
            loan.Status === "active" && remainingCents > 0 ? "Active" : "Closed",
            "loan-type-pill"
        );
        header.append(title, status);
        const vendor = createTextElement("p", `Vendor: ${loan.Vendor}`, "loan-vendor");
        const label = createTextElement("small", "Remaining balance", "loan-balance-label");
        const balance = createTextElement("strong", money(remainingCents / 100), "loan-balance-value");

        // Payment progress for this loan
        const track = document.createElement("div");
        track.className = "progress-track";
        track.setAttribute("role", "progressbar");
        track.setAttribute("aria-label", `${loan.Name} payment progress`);
        track.setAttribute("aria-valuemin", "0");
        track.setAttribute("aria-valuemax", "100");
        track.setAttribute("aria-valuenow", percent.toFixed(1));
        const fill = document.createElement("div");
        fill.className = "progress-fill";
        fill.style.width = `${percent}%`;
        track.appendChild(fill);
        const percentLabel = createTextElement("p", `${percent.toFixed(1)}% paid`, "loan-percent-label");
        const amounts = document.createElement("div");
        amounts.className = "loan-card-amounts";
        const paidText = createTextElement("span", `Paid: ${money(paidCents / 100)}`);
        const originalText = createTextElement("span", `Original: ${money(originalCents / 100)}`);
        const monthlyAmount = Number(loan.MonthlyAmount);
        const monthlyText = createTextElement(
            "span",
            monthlyAmount > 0 ? `Monthly: ${money(monthlyAmount)}` : "No fixed monthly amount"
        );
        amounts.append(paidText, originalText, monthlyText);
        card.append(header, vendor);
        if (loan.Category) {
            card.appendChild(createTextElement("p", `Category: ${loan.Category}`, "loan-vendor"));
        }
        if (loan.LoanSource) {
            const source = loan.LoanSource === "existing"
                ? `Existing loan · ${loan.MonthsCompleted} of ${loan.DurationMonths} months paid before registration`
                : `New loan · ${money(loan.NetProceeds)} received`;
            card.appendChild(createTextElement("p", source, "loan-vendor"));
            amounts.appendChild(createTextElement("span", `Total payable: ${money(loan.TotalPayable)}`));
            amounts.appendChild(createTextElement("span", `Monthly rate: ${loan.InterestRate}%`));
            amounts.appendChild(createTextElement("span", `Fees: ${money(loan.TotalFees)}`));
        }
        card.append(label, balance, track, percentLabel, amounts);
        if (loan.Status === "active" && remainingCents > 0) {
            const pay = document.createElement("button");
            pay.type = "button";
            pay.className = "button button-secondary loan-card-pay";
            pay.textContent = "View Loan";
            pay.addEventListener("click", () => loanPayment.open(loan.LoanID));
            card.appendChild(pay);
        }
        if (archived) {
            const last = payments.filter(p => p.LoanID === loan.LoanID).map(p => p.PaymentDate).sort().pop();
            archiveDetails(card, "Loan date", loan.DateOfLoan, loan.ClosedDate || (remainingCents === 0 ? last : null),
                loan.ClosingReason || (remainingCents === 0 ? "Complete" : null));
            card.appendChild(viewButton("History", () => openPaymentHistory(user.id, "loan", loan, schedules)));
        }
        return card;
    }

    // --- Monthly totals and outstanding balances ---
    function renderSummary() {
        const nowKey = getTodayDate();
        const thisMonth = schedules.filter(isDueThisMonth);
        const totalDueCents = thisMonth.reduce((sum, schedule) => sum + toCents(schedule.AmountDue), 0);
        const amountPaidCents = thisMonth.reduce(
            (sum, schedule) =>
                sum +
                Math.min(toCents(schedule.AmountDue), schedulePaidCents(schedule, payments)),
            0
        );
        const overdueCents = schedules
            .filter(schedule => hasActiveLoan(schedule) && schedule.DueDate < nowKey)
            .reduce((sum, schedule) => sum + scheduleRemainingCents(schedule, payments), 0);
        const outstandingCents = loans
            .filter(loan => loan.Status === "active")
            .reduce((sum, loan) => sum + loanRemainingCents(loan, payments), 0);
        const paidAllCents = loans.reduce((sum, loan) => sum + loanPaidCents(loan, payments), 0);
        const progress = paidPercentage(amountPaidCents, totalDueCents);
        document.getElementById("loanOutstanding").textContent = money(outstandingCents / 100);
        document.getElementById("loanDueMonth").textContent = money(totalDueCents / 100);
        document.getElementById("loanDueCount").textContent =
            `${thisMonth.length} ${thisMonth.length === 1 ? "installment" : "installments"} due this month`;
        document.getElementById("loanTotalPaid").textContent = money(paidAllCents / 100);
        document.getElementById("loanOverdue").textContent = money(overdueCents / 100);
        document.getElementById("monthPaid").textContent = money(amountPaidCents / 100);
        document.getElementById("monthScheduled").textContent = money(totalDueCents / 100);
        document.getElementById("monthProgressBar").style.width = `${progress}%`;
        document.getElementById("monthProgressTrack").setAttribute("aria-valuenow", progress.toFixed(1));
        document.getElementById("monthProgressText").textContent =
            totalDueCents > 0
                ? `${progress.toFixed(0)}% paid for this month`
                : "No payments due this month";
    }

    // --- Reload the data and update all three views ---
    async function refreshLoans() {
        ({ loans, schedules, payments } = await loadLoanData(user.id));
        renderSummary();
        renderDueSchedules();
        renderLoanCards();
    }

    // Connect the add and payment dialogs before the initial load.
    const loanPayment = setupLoanPaymentModal(user.id, refreshLoans);
    setupAddLoanModal(user.id, refreshLoans);
    setupArchiveView("Loans", value => {
        archived = value;
        renderLoanCards();
    });
    document.getElementById("toggleDueSchedules").addEventListener("click", event => {
        toggleSchedule(event.currentTarget, document.getElementById("dueSchedules"));
    });
    loanCards.textContent = "Loading your loans...";
    try {
        await refreshLoans();
    } catch (error) {
        logError("LOAD LOANS", error);
        loanCards.textContent =
            "Unable to load loan data. Refresh the page to try again.";
    }
}

// Start after the page elements are ready.
document.addEventListener("DOMContentLoaded", setupLoansPage);
