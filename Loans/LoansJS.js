// iSave | Loans

// --- Add loan modal ---
function setupAddLoanModal(userId, afterSave) {
    const modal = document.getElementById("addLoanModal");
    const form = document.getElementById("addLoanForm");
    const openButton = document.getElementById("addLoanButton");
    if (!modal || !form || !openButton) return;

    const nameInput = document.getElementById("newLoanName");
    const vendorInput = document.getElementById("newLoanVendor");
    const categoryInput = document.getElementById("newLoanCategory");
    const amountInput = document.getElementById("newLoanAmount");
    const interestRateInput = document.getElementById("newLoanInterestRate");
    const monthlyAmountInput = document.getElementById("newLoanMonthlyAmount");
    const loanDateInput = document.getElementById("newLoanDate");
    const durationInput = document.getElementById("newLoanDuration");
    const monthlyRequiredInput = document.getElementById("newLoanMonthlyRequired");
    const saveButton = document.getElementById("saveLoanButton");
    let operationId = "";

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

    // Calculate the monthly amount from the principal, monthly interest and duration.
    function updateMonthlyAmount() {
        const amount = Number(amountInput.value);
        const rate = Number(interestRateInput.value);
        const months = Number(durationInput.value);
        if (
            !amountInput.value ||
            !interestRateInput.value ||
            !durationInput.value ||
            !Number.isFinite(amount) ||
            amount <= 0 ||
            !Number.isFinite(rate) ||
            rate < 0 ||
            !Number.isInteger(months) ||
            months <= 0
        ) {
            monthlyAmountInput.value = "";
            return;
        }
        const monthlyInterest = amount * (rate / 100);
        const totalLoan = amount + monthlyInterest * months;
        monthlyAmountInput.value = (Math.round((totalLoan / months) * 100) / 100).toFixed(2);
    }

    function updateMonthlyRequirement() {
        monthlyAmountInput.required = monthlyRequiredInput.value === "yes";
    }

    function closeModal() {
        closeDialog(modal, openButton);
    }

    // Start each loan with a fresh operation ID and the default form settings.
    openButton.addEventListener("click", function () {
        form.reset();
        operationId = createOperationId();
        monthlyRequiredInput.value = "yes";
        interestRateInput.value = "0";
        updateMonthlyAmount();
        updateMonthlyRequirement();
        showDialog(modal);
        nameInput.focus();
    });
    document.getElementById("closeAddLoan").addEventListener("click", closeModal);
    document.getElementById("cancelAddLoan").addEventListener("click", closeModal);
    monthlyRequiredInput.addEventListener("change", updateMonthlyRequirement);
    [amountInput, interestRateInput, durationInput].forEach(input =>
        input.addEventListener("input", updateMonthlyAmount)
    );
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.hidden && !isMessageOpen()) closeModal();
    });

    // --- Validate the loan before sending it to Supabase ---
    form.addEventListener("submit", async function (event) {
        event.preventDefault();
        const name = nameInput.value.trim();
        const vendor = getLoanVendor();
        const category = getLoanCategory();
        const originalAmount = Number(amountInput.value);
        const interestRate = Number(interestRateInput.value);
        const monthlyRequired = monthlyRequiredInput.value === "yes";
        updateMonthlyAmount();
        const monthlyAmountValue = monthlyAmountInput.value.trim();
        const monthlyAmount = monthlyAmountValue ? Number(monthlyAmountValue) : null;
        const duration = Number(durationInput.value);
        const dateIsValid = isValidDateInput(loanDateInput.value);

        if (!name || !vendor || !category) {
            await showFormProblem(
                {
                    fieldId: !name ? "newLoanName" : !vendor ? "newLoanVendor" : "newLoanCategory",
                    title: "Missing information",
                    message: "Enter the loan name and select a vendor and category."
                },
                "warning"
            );
            return;
        }
        if (!Number.isFinite(originalAmount) || originalAmount <= 0 || hasExtraDecimals(originalAmount)) {
            await showFormProblem(
                {
                    fieldId: "newLoanAmount",
                    title: "Invalid loan amount",
                    message: "Enter an amount greater than zero with no more than two decimal places."
                },
                "warning"
            );
            return;
        }
        if (!interestRateInput.value || !Number.isFinite(interestRate) || interestRate < 0) {
            await showFormProblem(
                {
                    fieldId: "newLoanInterestRate",
                    title: "Invalid interest rate",
                    message: "Enter an interest rate of zero or greater."
                },
                "warning"
            );
            return;
        }
        if (
            monthlyRequired &&
            (!Number.isFinite(monthlyAmount) || monthlyAmount <= 0 || hasExtraDecimals(monthlyAmount))
        ) {
            await showFormProblem(
                {
                    fieldId: "newLoanMonthlyAmount",
                    title: "Invalid monthly amount",
                    message:
                        "Enter a monthly amount greater than zero with no more than two decimal places."
                },
                "warning"
            );
            return;
        }
        if (
            !monthlyRequired &&
            monthlyAmount !== null &&
            (!Number.isFinite(monthlyAmount) || monthlyAmount <= 0 || hasExtraDecimals(monthlyAmount))
        ) {
            await showFormProblem(
                {
                    fieldId: "newLoanMonthlyAmount",
                    title: "Invalid monthly amount",
                    message:
                        "Leave this blank or enter a positive amount with no more than two decimal places."
                },
                "warning"
            );
            return;
        }
        if (!Number.isInteger(duration) || duration <= 0) {
            await showFormProblem(
                {
                    fieldId: "newLoanDuration",
                    title: "Invalid loan duration",
                    message: "Enter a positive whole number of months."
                },
                "warning"
            );
            return;
        }
        if (!dateIsValid || loanDateInput.value > getTodayDate()) {
            await showFormProblem(
                {
                    fieldId: "newLoanDate",
                    title: "Invalid loan date",
                    message: "Enter a valid date of loan that is today or earlier."
                },
                "warning"
            );
            return;
        }

        // The database creates the loan and any required installments together.
        setButtonLoading(saveButton, true, "Saving...");
        try {
            const { data: authData, error: authError } = await db.auth.getUser();
            if (authError || authData.user?.id !== userId)
                throw new Error("Your login session changed. Please sign in again.");
            const { error } = await db.rpc("create_loan_with_schedule", {
                p_name: name,
                p_original_amount: toCents(originalAmount) / 100,
                p_monthly_amount: monthlyRequired ? toCents(monthlyAmount) / 100 : monthlyAmount,
                p_vendor: vendor,
                p_category: category,
                p_date_of_loan: loanDateInput.value,
                p_duration_months: duration,
                p_monthly_required: monthlyRequired,
                p_operation_id: operationId
            });
            if (error) throw error;

            setButtonLoading(saveButton, false);
            closeModal();
            form.reset();
            monthlyRequiredInput.value = "yes";
            updateMonthlyRequirement();

            // A refresh error does not undo a successful save.
            let refreshed = true;
            try {
                if (typeof afterSave === "function") await afterSave();
            } catch (refreshError) {
                refreshed = false;
                logError("REFRESH AFTER LOAN SAVE", refreshError);
            }
            await showMessage(
                "success",
                "Loan saved",
                refreshed
                    ? "Your loan and applicable payment schedule have been saved."
                    : "Your loan was saved, but the list could not refresh. Refresh the page to reload it."
            );
        } catch (error) {
            logError("SAVE LOAN", error);
            setButtonLoading(saveButton, false);
            const message = error.code === "PGRST202"
                ? "The loan form and database are out of sync. Ask the administrator to apply Database/loan_category_fix.sql in Supabase."
                : error.message || "The loan could not be saved.";
            await showMessage("error", "Loan not saved", message);
        }
    });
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
        const orderedLoans = loans.slice().sort((a, b) => String(a.Name).localeCompare(String(b.Name)));
        const activeCount = orderedLoans.filter(
            loan => loan.Status === "active" && loanRemainingCents(loan, payments) > 0
        ).length;
        document.getElementById("loanListCount").textContent =
            `${orderedLoans.length} ${orderedLoans.length === 1 ? "loan" : "loans"}`;
        if (!orderedLoans.length) {
            const empty = createTextElement(
                "div",
                "You don't have any loans yet. Add a loan to get started.",
                "loan-empty"
            );
            loanCards.appendChild(empty);
            return;
        }
        for (const loan of orderedLoans) {
            loanCards.appendChild(createLoanCard(loan));
        }
        document.getElementById("activeLoanCount").textContent =
            `${activeCount} active ${activeCount === 1 ? "loan" : "loans"}`;
    }

    // Build a single card from the loan and its payment history.
    function createLoanCard(loan) {
        const originalCents = toCents(loan.OriginalAmount);
        const paidCents = loanPaidCents(loan.LoanID, payments);
        const remainingCents = loanRemainingCents(loan, payments);
        const percent = paidPercentage(paidCents, originalCents);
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
        card.append(label, balance, track, percentLabel, amounts);
        if (loan.Status === "active" && remainingCents > 0) {
            const pay = document.createElement("button");
            pay.type = "button";
            pay.className = "button button-secondary loan-card-pay";
            pay.textContent = "Pay Loan";
            pay.addEventListener("click", () => loanPayment.open(loan.LoanID));
            card.appendChild(pay);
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
                Math.min(toCents(schedule.AmountDue), schedulePaidCents(schedule.ScheduleID, payments)),
            0
        );
        const overdueCents = schedules
            .filter(schedule => hasActiveLoan(schedule) && schedule.DueDate < nowKey)
            .reduce((sum, schedule) => sum + scheduleRemainingCents(schedule, payments), 0);
        const outstandingCents = loans
            .filter(loan => loan.Status === "active")
            .reduce((sum, loan) => sum + loanRemainingCents(loan, payments), 0);
        const paidAllCents = payments.reduce((sum, payment) => sum + toCents(payment.Amount), 0);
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
        const [loanResult, scheduleResult, paymentResult] = await Promise.all([
            db
                .from("Loans")
                .select(
                    "LoanID,Name,Type,Vendor,Category,OriginalAmount,MonthlyAmount,DateOfLoan,DueDay,DurationMonths,MonthlyRequired,Status"
                )
                .eq("UserID", user.id),
            db
                .from("LoanPaymentSchedules")
                .select("ScheduleID,LoanID,PeriodNumber,DueDate,AmountDue")
                .eq("UserID", user.id),
            db
                .from("LoanPayments")
                .select("PaymentID,LoanID,ScheduleID,Amount,PaymentDate,MonthOfPayment,Adjustment")
                .eq("UserID", user.id)
        ]);
        for (const result of [loanResult, scheduleResult, paymentResult]) {
            if (result.error) throw result.error;
        }
        loans = loanResult.data || [];
        schedules = scheduleResult.data || [];
        payments = paymentResult.data || [];
        renderSummary();
        renderDueSchedules();
        renderLoanCards();
    }

    // Connect the add and payment dialogs before the initial load.
    const loanPayment = setupLoanPaymentModal(user.id, refreshLoans);
    setupAddLoanModal(user.id, refreshLoans);
    document.getElementById("toggleDueSchedules").addEventListener("click", event => {
        toggleSchedule(event.currentTarget, document.getElementById("dueSchedules"));
    });
    loanCards.textContent = "Loading your loans...";
    try {
        await refreshLoans();
    } catch (error) {
        logError("LOAD LOANS", error);
        loanCards.textContent =
            "Unable to load loan data. Check Database/loan_category_fix.sql and your Supabase policies.";
    }
}

// Start after the page elements are ready.
document.addEventListener("DOMContentLoaded", setupLoansPage);
