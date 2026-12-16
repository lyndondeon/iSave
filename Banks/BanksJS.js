// iSave | Banks

// -----------------------------------------------------
// 6I. Banks & e-wallets page
// -----------------------------------------------------

async function setupBanksPage() {

    const content = document.getElementById("banksContent");
    if (!content) return;

    setupSidebar();
    setupLogout();

    const { data, error } = await db.auth.getSession();
    if (error) {
        logError("BANKS SESSION", error);
        content.textContent = "Unable to load your accounts. Refresh the page to try again.";
        return;
    }

    if (!data.session) {
        window.location.replace("../Login/Login.html");
        return;
    }

    const user = data.session.user;
    showUserInfo(user);

    const storageKey = `isave-bank-accounts:${user.id}`;
    const migratedKey = `${storageKey}:migrated`;
    const nameInput = document.getElementById("bankName");
    const vendorInput = document.getElementById("bankVendor");
    const balanceInput = document.getElementById("bankBalance");
    const modal = document.getElementById("bankModal");
    const form = document.getElementById("bankForm");
    const addButton = document.getElementById("addBankButton");
    const closeButton = document.getElementById("closeBankModal");
    const cancelButton = document.getElementById("cancelBank");
    const totalBalance = document.getElementById("totalBalance");
    const saveButton = form.querySelector('button[type="submit"]');
    let operationId = "";

    async function renderAccounts() {
        const { data: accounts, error: accountError } = await db.from("BankAccounts")
            .select("BankAccountID,Name,Vendor,Balance").eq("UserID", user.id).order("Name");
        if (accountError) throw accountError;
        const total = accounts.reduce(function (sum, account) { return sum + Number(account.Balance); }, 0);
        if (totalBalance) totalBalance.textContent = formatPeso(total);
        content.replaceChildren();

        if (accounts.length === 0) {
            const empty = document.createElement("div");
            empty.className = "banks-empty-state";
            empty.innerHTML = '<div class="banks-empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h18M5 10V7l7-4 7 4v3M5 10v9m4-9v9m6-9v9m4-9v9M3 21h18"/></svg></div><h4>No E-Wallets Yet</h4><p>Add your banks and e-wallets to easily view and manage your available balances in one place.</p>';
            content.appendChild(empty);
            return;
        }

        const grid = document.createElement("div");
        grid.className = "banks-grid";
        accounts.forEach(function (account) {
            const card = document.createElement("article");
            card.className = "bank-card";
            const name = document.createElement("h4");
            name.className = "bank-name";
            name.textContent = account.Name;
            const vendor = document.createElement("p");
            vendor.className = "bank-vendor";
            vendor.textContent = account.Vendor || "";
            const label = document.createElement("p");
            label.className = "bank-balance-label";
            label.textContent = "Available balance";
            const balance = document.createElement("p");
            balance.className = "bank-balance";
            balance.textContent = formatPeso(Number(account.Balance));
            card.append(name);
            if (vendor.textContent) card.appendChild(vendor);
            card.append(label, balance);
            grid.appendChild(card);
        });
        content.appendChild(grid);
    }

    function formatPeso(amount) {
        return new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(amount);
    }

    function closeModal() {
        modal.hidden = true;
        document.body.classList.remove("no-scroll");
        addButton.focus();
    }

    addButton.addEventListener("click", function () {
        form.reset();
        operationId = createOperationId();
        modal.hidden = false;
        document.body.classList.add("no-scroll");
        nameInput.focus();
    });
    closeButton.addEventListener("click", closeModal);
    cancelButton.addEventListener("click", closeModal);
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.hidden && !isMessageOpen()) closeModal();
    });

    form.addEventListener("submit", async function (event) {
        event.preventDefault();
        const name = nameInput.value.trim();
        const vendor = vendorInput.value.trim();
        const balanceValue = balanceInput.value;
        const balance = Number(balanceInput.value);
        const cents = Math.round(balance * 100);
        if (!name || !vendor || !balanceValue || !Number.isFinite(balance) || balance < 0
            || Math.abs(balance * 100 - cents) > 0.000001) {
            await showMessage("warning", "Check account details", "Enter a name, vendor, and a valid amount of zero or more with no more than two decimal places.");
            return;
        }

        setButtonLoading(saveButton, true, "Saving...");
        try {
            const { data: accountNames, error: namesError } = await db.from("BankAccounts")
                .select("Name").eq("UserID", user.id);
            if (namesError) throw namesError;
            if ((accountNames || []).some(account => String(account.Name).trim().toLowerCase() === name.toLowerCase())) {
                setButtonLoading(saveButton, false);
                await showFormProblem({
                    fieldId: "bankName",
                    title: "Account name already exists",
                    message: "Choose a different name. Account names must be unique for your account."
                }, "warning");
                return;
            }
            const { error: saveError } = await db.rpc("create_bank_account", {
                p_name: name,
                p_vendor: vendor,
                p_balance: cents / 100,
                p_date: getTodayDate(),
                p_operation_id: operationId
            });
            if (saveError) throw saveError;
            setButtonLoading(saveButton, false);
            closeModal();
            await renderAccounts();
        } catch (saveError) {
            logError("SAVE BANK ACCOUNT", saveError);
            setButtonLoading(saveButton, false);
            await showMessage("error", "Account not saved", saveError.message || "The account could not be saved.");
        }
    });

    try {
        // Move this browser's legacy accounts once, preserving their balances.
        if (!localStorage.getItem(migratedKey)) {
            const legacy = JSON.parse(localStorage.getItem(storageKey) || "[]");
            if (Array.isArray(legacy) && legacy.length) {
                const { error: migrationError } = await db.from("BankAccounts").insert(legacy.filter(account => account && typeof account.name === "string" && Number.isFinite(Number(account.balance)) && Number(account.balance) >= 0).map(account => ({ Name: account.name.trim(), Balance: Number(account.balance) })));
                if (migrationError) throw migrationError;
            }
            localStorage.setItem(migratedKey, "true");
        }
        await renderAccounts();
    } catch (loadError) {
        logError("LOAD BANK ACCOUNTS", loadError);
        content.textContent = "Unable to load bank accounts. Apply Database/loans_migration.sql and try again.";
    }
}

// Start Banks
document.addEventListener("DOMContentLoaded", function () {
    setupBanksPage();
});
