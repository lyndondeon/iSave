// iSave | Monthly Bills

// =====================================================
// 6K. MONTHLY BILLS PAGE (frontend preview only)
// =====================================================
// Bill data is kept in memory for this design preview. No database calls are made.
function setupMonthlyBillsPage() {
    const sidebar = document.getElementById("sidebar");
    const modal = document.getElementById("monthlyBillModal");
    const form = document.getElementById("monthlyBillForm");
    const cards = document.getElementById("billCards");
    const schedule = document.getElementById("billSchedule");
    if (!sidebar || !modal || !form || !cards || !schedule) return;

    const backdrop = document.getElementById("sidebarBackdrop");
    const openSidebar = document.getElementById("openSidebar");
    const closeSidebarButton = document.getElementById("closeSidebar");
    const categorySelect = document.getElementById("billCategory");
    const categoryGroup = document.getElementById("billCategoryGroup");
    const otherCategoryGroup = document.getElementById("otherBillCategoryGroup");
    const otherCategoryInput = document.getElementById("otherBillCategory");
    const amountInput = document.getElementById("billAmount");
    const fixedAmountToggle = document.getElementById("fixedBillAmount");
    const amountModeLabel = document.getElementById("billAmountModeLabel");
    const amountHint = document.getElementById("billAmountHint");
    const bills = [];
    const money = value => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(value);
    const today = new Date();
    document.getElementById("billMonthLabel").textContent = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(today);

    function hideModal() {
        modal.hidden = true;
        document.body.classList.remove("no-scroll");
        document.getElementById("addBillButton").focus();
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
    function render() {
        const fixedBills = bills.filter(bill => bill.amount !== null);
        const total = fixedBills.reduce((sum, bill) => sum + bill.amount, 0);
        const month = today.getMonth();
        const year = today.getFullYear();
        const due = bills.filter(bill => bill.date.getMonth() === month && bill.date.getFullYear() === year);
        const dueFixed = due.filter(bill => bill.amount !== null);
        const upcoming = bills.filter(bill => {
            const days = (bill.date - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000;
            return days >= 0 && days <= 7;
        });
        document.getElementById("billMonthlyTotal").textContent = money(total);
        document.getElementById("billDueTotal").textContent = money(dueFixed.reduce((sum, bill) => sum + bill.amount, 0));
        document.getElementById("billDueCount").textContent = due.length + (due.length === 1 ? " bill due" : " bills due");
        document.getElementById("billCategoryCount").textContent = new Set(bills.map(bill => bill.category)).size;
        document.getElementById("billUpcomingCount").textContent = upcoming.length;
        document.getElementById("billScheduledTotal").textContent = money(dueFixed.reduce((sum, bill) => sum + bill.amount, 0));
        document.getElementById("billScheduleCaption").textContent = bills.length ? due.length + " of " + bills.length + " bills are due this month." : "Add bills to see your monthly schedule.";
        document.getElementById("billListCount").textContent = bills.length + (bills.length === 1 ? " bill" : " bills");
        cards.replaceChildren();
        if (!bills.length) {
            const empty = document.createElement("p");
            empty.className = "loan-empty";
            empty.textContent = "No monthly bills added yet. Add your first bill to get started.";
            cards.appendChild(empty);
        }
        bills.forEach(bill => {
            const card = document.createElement("article"); card.className = "loan-card";
            const heading = document.createElement("div"); heading.className = "loan-card-heading";
            const name = document.createElement("h4"); name.textContent = bill.name;
            const category = document.createElement("span"); category.className = "loan-type-pill"; category.textContent = bill.category;
            heading.append(name, category);
            const vendor = document.createElement("p"); vendor.className = "loan-vendor"; vendor.textContent = bill.vendor;
            const label = document.createElement("span"); label.className = "loan-balance-label"; label.textContent = "Amount monthly";
            const amount = document.createElement("strong"); amount.className = "loan-balance-value"; amount.textContent = bill.amount === null ? "Tentative / Variable" : money(bill.amount);
            const details = document.createElement("div"); details.className = "loan-card-amounts";
            const dueDate = document.createElement("span"); dueDate.textContent = "Due " + new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(bill.date);
            const notes = document.createElement("span"); notes.textContent = bill.notes || "Monthly recurring";
            details.append(dueDate, notes); card.append(heading, vendor, label, amount, details); cards.appendChild(card);
        });
        schedule.replaceChildren();
        due.sort((a, b) => a.date - b.date).forEach(bill => {
            const row = document.createElement("div"); row.className = "due-schedule-row";
            const details = document.createElement("div"); details.className = "due-schedule-details";
            const date = document.createElement("strong"); date.textContent = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(bill.date);
            const title = document.createElement("span"); title.className = "due-loan-name"; title.textContent = bill.name;
            const type = document.createElement("small"); type.textContent = bill.category + " - " + bill.vendor;
            details.append(date, title, type);
            const amount = document.createElement("strong"); amount.textContent = bill.amount === null ? "Tentative / Variable" : money(bill.amount);
            row.append(details, amount); schedule.appendChild(row);
        });
    }

    document.getElementById("addBillButton").addEventListener("click", function () {
        form.reset();
        updateCategoryInput();
        updateAmountMode();
        modal.hidden = false;
        document.body.classList.add("no-scroll");
        document.getElementById("billName").focus();
    });
    categorySelect.addEventListener("change", updateCategoryInput);
    fixedAmountToggle.addEventListener("change", updateAmountMode);
    document.getElementById("closeBillModal").addEventListener("click", hideModal);
    document.getElementById("cancelBillModal").addEventListener("click", hideModal);
    modal.addEventListener("click", event => { if (event.target === modal) hideModal(); });
    form.addEventListener("submit", function (event) {
        event.preventDefault();
        const dateParts = document.getElementById("billDate").value.split("-").map(Number);
        const date = new Date(dateParts[0], dateParts[1] - 1, dateParts[2]);
        const amount = fixedAmountToggle.checked ? Number(amountInput.value) : null;
        if (!Number.isFinite(date.getTime()) || (amount !== null && (!Number.isFinite(amount) || amount <= 0))) return;
        const selectedCategory = categorySelect.value === "Others" ? otherCategoryInput.value.trim() : categorySelect.value;
        if (!selectedCategory) { otherCategoryInput.focus(); return; }
        bills.push({
            name: document.getElementById("billName").value.trim(),
            date,
            category: selectedCategory,
            amount,
            vendor: document.getElementById("billVendor").value.trim(),
            notes: document.getElementById("billNotes").value.trim()
        });
        render();
        hideModal();
    });
    document.getElementById("toggleBillSchedule").addEventListener("click", function () {
        schedule.hidden = !schedule.hidden;
        this.setAttribute("aria-expanded", String(!schedule.hidden));
        this.textContent = schedule.hidden ? "View" : "Hide";
    });
    function dismissSidebar() {
        sidebar.classList.remove("open");
        backdrop.classList.remove("visible");
        document.body.classList.remove("no-scroll");
        openSidebar.setAttribute("aria-expanded", "false");
    }
    openSidebar.addEventListener("click", function () {
        sidebar.classList.add("open"); backdrop.classList.add("visible"); document.body.classList.add("no-scroll");
        this.setAttribute("aria-expanded", "true"); closeSidebarButton.focus();
    });
    closeSidebarButton.addEventListener("click", dismissSidebar);
    backdrop.addEventListener("click", dismissSidebar);
    sidebar.querySelectorAll("a.nav-link").forEach(link => link.addEventListener("click", dismissSidebar));
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            if (!modal.hidden) hideModal();
            if (sidebar.classList.contains("open")) dismissSidebar();
        }
    });
    render();
}

// Start Monthly Bills
document.addEventListener("DOMContentLoaded", function () {
    setupMonthlyBillsPage();
});
