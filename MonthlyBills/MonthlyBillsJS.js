// iSave | Monthly Bills

// --- Monthly bills preview ---
// Bill data is kept in memory for this design preview. No database calls are made.
function setupMonthlyBillsPage() {
    const sidebar = document.getElementById("sidebar");
    const modal = document.getElementById("monthlyBillModal");
    const form = document.getElementById("monthlyBillForm");
    const cards = document.getElementById("billCards");
    const schedule = document.getElementById("billSchedule");
    if (!sidebar || !modal || !form || !cards || !schedule) return;

    // Sidebar controls
    const backdrop = document.getElementById("sidebarBackdrop");
    const openSidebar = document.getElementById("openSidebar");
    const closeSidebarButton = document.getElementById("closeSidebar");

    // Category and amount fields
    const categorySelect = document.getElementById("billCategory");
    const categoryGroup = document.getElementById("billCategoryGroup");
    const otherCategoryGroup = document.getElementById("otherBillCategoryGroup");
    const otherCategoryInput = document.getElementById("otherBillCategory");
    const amountInput = document.getElementById("billAmount");
    const fixedAmountToggle = document.getElementById("fixedBillAmount");
    const amountModeLabel = document.getElementById("billAmountModeLabel");
    const amountHint = document.getElementById("billAmountHint");

    // This list lasts until the page is reloaded.
    const bills = [];

    const today = new Date();
    document.getElementById("billMonthLabel").textContent = new Intl.DateTimeFormat("en", {
        month: "long",
        year: "numeric"
    }).format(today);

    // --- Bill form settings ---
    function hideModal() {
        closeDialog(modal, document.getElementById("addBillButton"));
    }

    function updateCategoryInput() {
        const showOtherCategory = categorySelect.value === "Others";
        otherCategoryGroup.hidden = !showOtherCategory;
        categoryGroup.classList.toggle("full-width", !showOtherCategory);
        otherCategoryGroup.classList.toggle("full-width", !showOtherCategory);
        otherCategoryInput.required = showOtherCategory;
        if (!showOtherCategory) otherCategoryInput.value = "";
    }

    function updateAmountMode() {
        const fixed = fixedAmountToggle.checked;
        amountInput.disabled = !fixed;
        amountInput.required = fixed;
        amountInput.value = fixed ? amountInput.value : "";
        amountModeLabel.textContent = fixed ? "Fixed monthly amount" : "Tentative / variable";
        amountHint.hidden = fixed;
    }

    // --- Bill totals ---
    // A null amount means the bill is variable. Count it, but leave it out of fixed totals.
    function fixedTotal(list) {
        return list.filter(bill => bill.amount !== null).reduce((sum, bill) => sum + bill.amount, 0);
    }

    function billAmountLabel(bill) {
        return bill.amount === null ? "Tentative / Variable" : formatPeso(bill.amount);
    }

    function renderSummary(due) {
        const total = fixedTotal(bills);
        const dueTotal = fixedTotal(due);
        const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
        const millisecondsPerDay = 24 * 60 * 60 * 1000;

        const upcoming = bills.filter(bill => {
            const days = (bill.date - startOfToday) / millisecondsPerDay;
            return days >= 0 && days <= 7;
        });

        document.getElementById("billMonthlyTotal").textContent = formatPeso(total);
        document.getElementById("billDueTotal").textContent = formatPeso(dueTotal);
        document.getElementById("billDueCount").textContent =
            due.length + (due.length === 1 ? " bill due" : " bills due");
        document.getElementById("billCategoryCount").textContent = new Set(
            bills.map(bill => bill.category)
        ).size;
        document.getElementById("billUpcomingCount").textContent = upcoming.length;
        document.getElementById("billScheduledTotal").textContent = formatPeso(dueTotal);
        document.getElementById("billScheduleCaption").textContent = bills.length
            ? due.length + " of " + bills.length + " bills are due this month."
            : "Add bills to see your monthly schedule.";
        document.getElementById("billListCount").textContent =
            bills.length + (bills.length === 1 ? " bill" : " bills");
    }

    // --- All bill cards ---
    function renderBillCards() {
        cards.replaceChildren();
        if (!bills.length) {
            const empty = createTextElement(
                "p",
                "No monthly bills added yet. Add your first bill to get started.",
                "loan-empty"
            );
            cards.appendChild(empty);
        }
        bills.forEach(bill => {
            const card = document.createElement("article");
            card.className = "loan-card";
            const heading = document.createElement("div");
            heading.className = "loan-card-heading";
            const name = createTextElement("h4", bill.name);
            const category = createTextElement("span", bill.category, "loan-type-pill");
            heading.append(name, category);
            const vendor = createTextElement("p", bill.vendor, "loan-vendor");
            const label = createTextElement("span", "Amount monthly", "loan-balance-label");
            const amount = createTextElement("strong", billAmountLabel(bill), "loan-balance-value");
            const details = document.createElement("div");
            details.className = "loan-card-amounts";
            const dueDate = createTextElement(
                "span",
                "Due " +
                    new Intl.DateTimeFormat("en", {
                        month: "short",
                        day: "numeric",
                        year: "numeric"
                    }).format(bill.date)
            );
            const notes = createTextElement("span", bill.notes || "Monthly recurring");
            details.append(dueDate, notes);
            card.append(heading, vendor, label, amount, details);
            cards.appendChild(card);
        });
    }

    // --- Only bills due this month, in date order ---
    function renderBillSchedule(due) {
        schedule.replaceChildren();
        due.sort((a, b) => a.date - b.date).forEach(bill => {
            const row = document.createElement("div");
            row.className = "due-schedule-row";
            const details = document.createElement("div");
            details.className = "due-schedule-details";
            const date = createTextElement(
                "strong",
                new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(bill.date)
            );
            const title = createTextElement("span", bill.name, "due-loan-name");
            const type = createTextElement("small", bill.category + " - " + bill.vendor);
            details.append(date, title, type);
            const amount = createTextElement("strong", billAmountLabel(bill));
            row.append(details, amount);
            schedule.appendChild(row);
        });
    }

    function renderBills() {
        const month = today.getMonth();
        const year = today.getFullYear();
        const due = bills.filter(
            bill => bill.date.getMonth() === month && bill.date.getFullYear() === year
        );
        renderSummary(due);
        renderBillCards();
        renderBillSchedule(due);
    }

    // --- Open and close the form ---
    document.getElementById("addBillButton").addEventListener("click", function () {
        form.reset();
        updateCategoryInput();
        updateAmountMode();
        showDialog(modal);
        document.getElementById("billName").focus();
    });
    categorySelect.addEventListener("change", updateCategoryInput);
    fixedAmountToggle.addEventListener("change", updateAmountMode);
    document.getElementById("closeBillModal").addEventListener("click", hideModal);
    document.getElementById("cancelBillModal").addEventListener("click", hideModal);
    modal.addEventListener("click", event => {
        if (event.target === modal) hideModal();
    });

    // --- Add a bill to the preview ---
    form.addEventListener("submit", function (event) {
        event.preventDefault();

        // Construct a local date. The month index starts at zero.
        const dateParts = document.getElementById("billDate").value.split("-").map(Number);
        const date = new Date(dateParts[0], dateParts[1] - 1, dateParts[2]);
        const amount = fixedAmountToggle.checked ? Number(amountInput.value) : null;
        if (
            !Number.isFinite(date.getTime()) ||
            (amount !== null && (!Number.isFinite(amount) || amount <= 0))
        )
            return;
        const selectedCategory =
            categorySelect.value === "Others" ? otherCategoryInput.value.trim() : categorySelect.value;
        if (!selectedCategory) {
            otherCategoryInput.focus();
            return;
        }
        bills.push({
            name: document.getElementById("billName").value.trim(),
            date,
            category: selectedCategory,
            amount,
            vendor: document.getElementById("billVendor").value.trim(),
            notes: document.getElementById("billNotes").value.trim()
        });
        renderBills();
        hideModal();
    });

    // --- Schedule and mobile menu ---
    document.getElementById("toggleBillSchedule").addEventListener("click", function () {
        toggleSchedule(this, schedule);
    });

    function dismissSidebar() {
        sidebar.classList.remove("open");
        backdrop.classList.remove("visible");
        document.body.classList.remove("no-scroll");
        openSidebar.setAttribute("aria-expanded", "false");
    }
    openSidebar.addEventListener("click", function () {
        sidebar.classList.add("open");
        backdrop.classList.add("visible");
        document.body.classList.add("no-scroll");
        this.setAttribute("aria-expanded", "true");
        closeSidebarButton.focus();
    });
    closeSidebarButton.addEventListener("click", dismissSidebar);
    backdrop.addEventListener("click", dismissSidebar);
    sidebar.querySelectorAll("a.nav-link").forEach(link => link.addEventListener("click", dismissSidebar));

    // Escape dismisses any open bill form and sidebar.
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            if (!modal.hidden) hideModal();
            if (sidebar.classList.contains("open")) dismissSidebar();
        }
    });

    // Show the empty preview until the user adds a bill.
    renderBills();
}

// Start after the page elements are ready.
document.addEventListener("DOMContentLoaded", setupMonthlyBillsPage);
