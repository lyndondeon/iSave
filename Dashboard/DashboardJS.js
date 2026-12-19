// iSave | Dashboard

// Show the navigation first, then load data for the signed-in user.
async function setupDashboard() {
    const tableBody = document.getElementById("transactionTableBody");

    if (!tableBody) return;

    setupSidebar();
    setupLogout();
    setupTransactionTable(tableBody);

    try {
        // Only logged-in users can see the dashboard
        const { data, error } = await db.auth.getSession();

        if (error) throw error;

        if (!data.session) {
            window.location.replace("../Login/Login.html");
            return;
        }

        const user = data.session.user;

        showUserInfo(user);

        const updateCharts = setupDashboardCharts();
        async function refreshHistory() {
            const transactions = await loadTransactions(tableBody, user.id);
            updateCharts(transactions);
        }

        function refreshAfterSave() {
            return Promise.all([refreshHistory(), loadDashboardBalance(user.id)]);
        }
        const loanPayment = setupLoanPaymentModal(user.id, refreshAfterSave);
        setupTransactionModal(user.id, loanPayment.open, refreshAfterSave);

        // Initial load shows the recent transactions before the account total.
        await refreshHistory();
        await loadDashboardBalance(user.id);
    } catch (error) {
        logError("DASHBOARD", error);
        document.getElementById("chartDates").textContent = "Unable to refresh the dashboard.";
        showTableMessage(tableBody, "Failed to load transactions. Refresh the page to try again.");
    }
}

// Start after the page elements are ready.
document.addEventListener("DOMContentLoaded", setupDashboard);
