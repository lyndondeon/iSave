// iSave | Dashboard

// Show the navigation first, then load data for the signed-in user.
async function setupDashboard() {
    const tableBody = document.getElementById("transactionTableBody");

    if (!tableBody) return;

    setupSidebar();
    setupLogout();
    setupTransactionDetailsModal();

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

        // A loan payment affects both the history and the balance.
        function refreshAfterPayment() {
            return Promise.all([loadTransactions(tableBody, user.id), loadDashboardBalance(user.id)]);
        }
        const loanPayment = setupLoanPaymentModal(user.id, refreshAfterPayment);
        setupTransactionModal(tableBody, user.id, loanPayment.open);

        // Initial load shows the recent transactions before the account total.
        await loadTransactions(tableBody, user.id);
        await loadDashboardBalance(user.id);
    } catch (error) {
        logError("DASHBOARD", error);
        showTableMessage(tableBody, "Failed to load transactions. Refresh the page to try again.");
    }
}

// Start after the page elements are ready.
document.addEventListener("DOMContentLoaded", setupDashboard);
