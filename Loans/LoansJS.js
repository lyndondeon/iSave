// iSave | Loans

// -----------------------------------------------------
// 6J. Add loan modal
// -----------------------------------------------------
function setupAddLoanModal(userId, afterSave) {

    const modal = document.getElementById("addLoanModal");
    const form = document.getElementById("addLoanForm");
    const openButton = document.getElementById("addLoanButton");
    if (!modal || !form || !openButton) return;

    const nameInput = document.getElementById("newLoanName");
    const vendorInput = document.getElementById("newLoanVendor");
    const amountInput = document.getElementById("newLoanAmount");
    const interestRateInput = document.getElementById("newLoanInterestRate");
    const monthlyAmountInput = document.getElementById("newLoanMonthlyAmount");
    const loanDateInput = document.getElementById("newLoanDate");
    const durationInput = document.getElementById("newLoanDuration");
    const monthlyRequiredInput = document.getElementById("newLoanMonthlyRequired");
    const saveButton = document.getElementById("saveLoanButton");
    let operationId = "";

    function updateMonthlyAmount() {
        const amount = Number(amountInput.value);
        const rate = Number(interestRateInput.value);
        const months = Number(durationInput.value);
        if (!amountInput.value || !interestRateInput.value || !durationInput.value
            || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(rate) || rate < 0
            || !Number.isInteger(months) || months <= 0) {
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
        modal.hidden = true;
        document.body.classList.remove("no-scroll");
        openButton.focus();
    }

    openButton.addEventListener("click", function () {
        form.reset();
        operationId = createOperationId();
        monthlyRequiredInput.value = "yes";
        interestRateInput.value = "0";
        updateMonthlyAmount();
        updateMonthlyRequirement();
        modal.hidden = false;
        document.body.classList.add("no-scroll");
        nameInput.focus();
    });
    document.getElementById("closeAddLoan").addEventListener("click", closeModal);
    document.getElementById("cancelAddLoan").addEventListener("click", closeModal);
    monthlyRequiredInput.addEventListener("change", updateMonthlyRequirement);
    [amountInput, interestRateInput, durationInput].forEach(input => input.addEventListener("input", updateMonthlyAmount));
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.hidden && !isMessageOpen()) closeModal();
    });

    form.addEventListener("submit", async function (event) {
        event.preventDefault();
        const name = nameInput.value.trim();
        const vendor = vendorInput.value.trim();
        const originalAmount = Number(amountInput.value);
        const interestRate = Number(interestRateInput.value);
        const monthlyRequired = monthlyRequiredInput.value === "yes";
        updateMonthlyAmount();
        const monthlyAmountValue = monthlyAmountInput.value.trim();
        const monthlyAmount = monthlyAmountValue ? Number(monthlyAmountValue) : null;
        const duration = Number(durationInput.value);
        const dateParts = loanDateInput.value.split("-").map(Number);
        const parsedDate = dateParts.length === 3 && dateParts.every(Number.isInteger)
            ? new Date(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2]))
            : null;
        const dateIsValid = parsedDate && Number.isFinite(parsedDate.getTime())
            && parsedDate.toISOString().slice(0, 10) === loanDateInput.value;

        if (!name || !vendor) {
            await showFormProblem({ fieldId: !name ? "newLoanName" : "newLoanVendor", title: "Missing information", message: "Enter the loan name and lender/vendor." }, "warning");
            return;
        }
        if (!Number.isFinite(originalAmount) || originalAmount <= 0 || Math.abs(originalAmount * 100 - Math.round(originalAmount * 100)) > 0.000001) {
            await showFormProblem({ fieldId: "newLoanAmount", title: "Invalid loan amount", message: "Enter an amount greater than zero with no more than two decimal places." }, "warning");
            return;
        }
        if (!interestRateInput.value || !Number.isFinite(interestRate) || interestRate < 0) {
            await showFormProblem({ fieldId: "newLoanInterestRate", title: "Invalid interest rate", message: "Enter an interest rate of zero or greater." }, "warning");
            return;
        }
        if (monthlyRequired && (!Number.isFinite(monthlyAmount) || monthlyAmount <= 0
            || Math.abs(monthlyAmount * 100 - Math.round(monthlyAmount * 100)) > 0.000001)) {
            await showFormProblem({ fieldId: "newLoanMonthlyAmount", title: "Invalid monthly amount", message: "Enter a monthly amount greater than zero with no more than two decimal places." }, "warning");
            return;
        }
        if (!monthlyRequired && monthlyAmount !== null && (!Number.isFinite(monthlyAmount) || monthlyAmount <= 0
            || Math.abs(monthlyAmount * 100 - Math.round(monthlyAmount * 100)) > 0.000001)) {
            await showFormProblem({ fieldId: "newLoanMonthlyAmount", title: "Invalid monthly amount", message: "Leave this blank or enter a positive amount with no more than two decimal places." }, "warning");
            return;
        }
        if (!Number.isInteger(duration) || duration <= 0) {
            await showFormProblem({ fieldId: "newLoanDuration", title: "Invalid loan duration", message: "Enter a positive whole number of months." }, "warning");
            return;
        }
        if (!dateIsValid || loanDateInput.value > getTodayDate()) {
            await showFormProblem({ fieldId: "newLoanDate", title: "Invalid loan date", message: "Enter a valid date of loan that is today or earlier." }, "warning");
            return;
        }

        setButtonLoading(saveButton, true, "Saving...");
        try {
            const { data: authData, error: authError } = await db.auth.getUser();
            if (authError || authData.user?.id !== userId) throw new Error("Your login session changed. Please sign in again.");
            const { error } = await db.rpc("create_loan_with_schedule", {
                p_name: name,
                p_original_amount: Math.round(originalAmount * 100) / 100,
                p_monthly_amount: monthlyRequired ? Math.round(monthlyAmount * 100) / 100 : monthlyAmount,
                p_vendor: vendor,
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
            let refreshed = true;
            try {
                if (typeof afterSave === "function") await afterSave();
            } catch (refreshError) {
                refreshed = false;
                logError("REFRESH AFTER LOAN SAVE", refreshError);
            }
            await showMessage("success", "Loan saved", refreshed
                ? "Your loan and applicable payment schedule have been saved."
                : "Your loan was saved, but the list could not refresh. Refresh the page to reload it.");
        } catch (error) {
            logError("SAVE LOAN", error);
            setButtonLoading(saveButton, false);
            await showMessage("error", "Loan not saved", error.message || "The loan could not be saved.");
        }
    });

}

// -----------------------------------------------------
// 6K. Loans page
// -----------------------------------------------------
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
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const dateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const monthLabel = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric" }).format(monthStart);
    document.getElementById("loanMonthLabel").textContent = monthLabel;
    document.getElementById("scheduleTitle").textContent = `Due Date for the Month of ${monthLabel}`;

    let loans = [];
    let schedules = [];
    let payments = [];

    function cents(value) { return Math.round(Number(value) * 100); }
    function money(value) { return formatPeso(Math.max(0, Number(value) || 0)); }
    function schedulePaidCents(scheduleId) {
        return payments.filter(payment => payment.ScheduleID === scheduleId)
            .reduce((sum, payment) => sum + cents(payment.Amount), 0);
    }
    function loanPaidCents(loanId) {
        return payments.filter(payment => payment.LoanID === loanId)
            .reduce((sum, payment) => sum + cents(payment.Amount), 0);
    }
    function scheduleRemainingCents(schedule) {
        return Math.max(0, cents(schedule.AmountDue) - schedulePaidCents(schedule.ScheduleID));
    }
    function loanRemainingCents(loan) {
        return Math.max(0, cents(loan.OriginalAmount) - loanPaidCents(loan.LoanID));
    }
    function paymentStatus(schedule) {
        const remaining = scheduleRemainingCents(schedule);
        if (remaining === 0) return "Paid";
        return remaining < cents(schedule.AmountDue) ? "Partially paid" : "Unpaid";
    }

    function renderDueSchedules() {
        const holder = document.getElementById("dueSchedules");
        holder.replaceChildren();
        const monthSchedules = schedules.filter(schedule => {
            const loan = loans.find(item => item.LoanID === schedule.LoanID);
            return loan && loan.Status === "active" && loanRemainingCents(loan) > 0
                && schedule.DueDate >= dateKey(monthStart) && schedule.DueDate < dateKey(nextMonth);
        })
            .sort((a, b) => a.DueDate.localeCompare(b.DueDate));
        if (!monthSchedules.length) {
            const empty = document.createElement("p");
            empty.className = "loan-empty";
            empty.textContent = "No payment schedules are due this month.";
            holder.appendChild(empty);
            return;
        }
        monthSchedules.forEach(schedule => {
            const loan = loans.find(item => item.LoanID === schedule.LoanID);
            if (!loan) return;
            const remaining = scheduleRemainingCents(schedule);
            const row = document.createElement("article");
            row.className = "due-schedule-row";
            const details = document.createElement("div");
            details.className = "due-schedule-details";
            const due = document.createElement("strong");
            due.textContent = formatDate(schedule.DueDate);
            const name = document.createElement("span");
            name.className = "due-loan-name";
            name.textContent = loan.Name;
            const vendor = document.createElement("small");
            vendor.textContent = `Vendor: ${loan.Vendor}`;
            details.append(due, name, vendor);
            const amount = document.createElement("div");
            amount.className = "due-schedule-amount";
            const value = document.createElement("strong");
            value.textContent = money(remaining / 100);
            const status = document.createElement("small");
            status.textContent = paymentStatus(schedule);
            amount.append(value, status);
            row.append(details, amount);
            if (remaining > 0 && loan.Status === "active" && loanRemainingCents(loan) > 0) {
                const pay = document.createElement("button");
                pay.type = "button";
                pay.className = "button button-primary due-pay-button";
                pay.textContent = "Pay";
                pay.addEventListener("click", () => loanPayment.open(loan.LoanID, schedule.ScheduleID));
                row.appendChild(pay);
            }
            holder.appendChild(row);
        });
    }

    function renderLoanCards() {
        loanCards.replaceChildren();
        const orderedLoans = loans.slice().sort((a, b) => String(a.Name).localeCompare(String(b.Name)));
        const activeCount = orderedLoans.filter(loan => loan.Status === "active" && loanRemainingCents(loan) > 0).length;
        document.getElementById("loanListCount").textContent = `${orderedLoans.length} ${orderedLoans.length === 1 ? "loan" : "loans"}`;
        if (!orderedLoans.length) {
            const empty = document.createElement("div");
            empty.className = "loan-empty";
            empty.textContent = "You don't have any loans yet. Add a loan to get started.";
            loanCards.appendChild(empty);
            return;
        }
        orderedLoans.forEach(loan => {
            const originalCents = cents(loan.OriginalAmount);
            const paidCents = loanPaidCents(loan.LoanID);
            const remainingCents = loanRemainingCents(loan);
            const percent = originalCents > 0 ? Math.max(0, Math.min(100, paidCents / originalCents * 100)) : 0;
            const card = document.createElement("article");
            card.className = "loan-card";
            const header = document.createElement("div");
            header.className = "loan-card-heading";
            const title = document.createElement("h4");
            title.textContent = loan.Name;
            const status = document.createElement("span");
            status.className = "loan-type-pill";
            status.textContent = loan.Status === "active" && remainingCents > 0 ? "Active" : "Closed";
            header.append(title, status);
            const vendor = document.createElement("p");
            vendor.className = "loan-vendor";
            vendor.textContent = `Vendor: ${loan.Vendor}`;
            const label = document.createElement("small");
            label.className = "loan-balance-label";
            label.textContent = "Remaining balance";
            const balance = document.createElement("strong");
            balance.className = "loan-balance-value";
            balance.textContent = money(remainingCents / 100);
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
            const percentLabel = document.createElement("p");
            percentLabel.className = "loan-percent-label";
            percentLabel.textContent = `${percent.toFixed(1)}% paid`;
            const amounts = document.createElement("div");
            amounts.className = "loan-card-amounts";
            const paidText = document.createElement("span");
            paidText.textContent = `Paid: ${money(paidCents / 100)}`;
            const originalText = document.createElement("span");
            originalText.textContent = `Original: ${money(originalCents / 100)}`;
            const monthlyAmount = Number(loan.MonthlyAmount);
            const monthlyText = document.createElement("span");
            monthlyText.textContent = monthlyAmount > 0 ? `Monthly: ${money(monthlyAmount)}` : "No fixed monthly amount";
            amounts.append(paidText, originalText, monthlyText);
            card.append(header, vendor, label, balance, track, percentLabel, amounts);
            if (loan.Status === "active" && remainingCents > 0) {
                const pay = document.createElement("button");
                pay.type = "button";
                pay.className = "button button-secondary loan-card-pay";
                pay.textContent = "Pay Loan";
                pay.addEventListener("click", () => loanPayment.open(loan.LoanID));
                card.appendChild(pay);
            }
            loanCards.appendChild(card);
        });
        document.getElementById("activeLoanCount").textContent = `${activeCount} active ${activeCount === 1 ? "loan" : "loans"}`;
    }

    function renderSummary() {
        const nowKey = dateKey(new Date());
        const activeSchedule = schedule => {
            const loan = loans.find(item => item.LoanID === schedule.LoanID);
            return loan && loan.Status === "active" && loanRemainingCents(loan) > 0;
        };
        const thisMonth = schedules.filter(schedule => activeSchedule(schedule)
            && schedule.DueDate >= dateKey(monthStart) && schedule.DueDate < dateKey(nextMonth));
        const totalDueCents = thisMonth.reduce((sum, schedule) => sum + cents(schedule.AmountDue), 0);
        const amountPaidCents = thisMonth.reduce((sum, schedule) => sum + Math.min(cents(schedule.AmountDue), schedulePaidCents(schedule.ScheduleID)), 0);
        const overdueCents = schedules.filter(schedule => activeSchedule(schedule) && schedule.DueDate < nowKey)
            .reduce((sum, schedule) => sum + scheduleRemainingCents(schedule), 0);
        const outstandingCents = loans.filter(loan => loan.Status === "active")
            .reduce((sum, loan) => sum + loanRemainingCents(loan), 0);
        const paidAllCents = payments.reduce((sum, payment) => sum + cents(payment.Amount), 0);
        const progress = totalDueCents > 0 ? Math.max(0, Math.min(100, amountPaidCents / totalDueCents * 100)) : 0;
        document.getElementById("loanOutstanding").textContent = money(outstandingCents / 100);
        document.getElementById("loanDueMonth").textContent = money(totalDueCents / 100);
        document.getElementById("loanDueCount").textContent = `${thisMonth.length} ${thisMonth.length === 1 ? "installment" : "installments"} due this month`;
        document.getElementById("loanTotalPaid").textContent = money(paidAllCents / 100);
        document.getElementById("loanOverdue").textContent = money(overdueCents / 100);
        document.getElementById("monthPaid").textContent = money(amountPaidCents / 100);
        document.getElementById("monthScheduled").textContent = money(totalDueCents / 100);
        document.getElementById("monthProgressBar").style.width = `${progress}%`;
        document.getElementById("monthProgressTrack").setAttribute("aria-valuenow", progress.toFixed(1));
        document.getElementById("monthProgressText").textContent = totalDueCents > 0 ? `${progress.toFixed(0)}% paid for this month` : "No payments due this month";
    }

    async function refreshLoans() {
        const [loanResult, scheduleResult, paymentResult] = await Promise.all([
            db.from("Loans").select("LoanID,Name,Type,Vendor,OriginalAmount,MonthlyAmount,DateOfLoan,DueDay,DurationMonths,MonthlyRequired,Status").eq("UserID", user.id),
            db.from("LoanPaymentSchedules").select("ScheduleID,LoanID,PeriodNumber,DueDate,AmountDue").eq("UserID", user.id),
            db.from("LoanPayments").select("PaymentID,LoanID,ScheduleID,Amount,PaymentDate,MonthOfPayment,Adjustment").eq("UserID", user.id)
        ]);
        for (const result of [loanResult, scheduleResult, paymentResult]) if (result.error) throw result.error;
        loans = loanResult.data || [];
        schedules = scheduleResult.data || [];
        payments = paymentResult.data || [];
        renderSummary();
        renderDueSchedules();
        renderLoanCards();
    }

    const loanPayment = setupLoanPaymentModal(user.id, refreshLoans);
    setupAddLoanModal(user.id, refreshLoans);
    document.getElementById("toggleDueSchedules").addEventListener("click", event => {
        const panel = document.getElementById("dueSchedules");
        panel.hidden = !panel.hidden;
        event.currentTarget.setAttribute("aria-expanded", String(!panel.hidden));
        event.currentTarget.textContent = panel.hidden ? "View" : "Hide";
    });
    loanCards.textContent = "Loading your loans...";
    try {
        await refreshLoans();
    } catch (error) {
        logError("LOAD LOANS", error);
        loanCards.textContent = "Unable to load loan data. Apply Database/loans_migration.sql and check your Supabase policies.";
    }

}

// Start Loans
document.addEventListener("DOMContentLoaded", function () {
    setupLoansPage();
});
