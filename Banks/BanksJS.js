// iSave | Banks

// Check the session before loading accounts.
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

    // Account form and storage keys for the signed-in user
    const storageKey = `isave-bank-accounts:${user.id}`;
    const migratedKey = `${storageKey}:migrated`;
    const nameInput = document.getElementById("bankName");
    const vendorInput = document.getElementById("bankVendor");
    const balanceInput = document.getElementById("bankBalance");
    const cashToggle = document.getElementById("bankCashToggle");
    const cashState = document.getElementById("bankCashState");
    const modal = document.getElementById("bankModal");
    const form = document.getElementById("bankForm");
    const addButton = document.getElementById("addBankButton");
    const closeButton = document.getElementById("closeBankModal");
    const cancelButton = document.getElementById("cancelBank");
    const totalBalance = document.getElementById("totalBalance");
    const saveButton = form.querySelector('button[type="submit"]');
    let operationId = "";

    const getBankVendor = setupSearchableDropdown(vendorInput, [
        traditionalBanks,
        {
            label: "Digital Bank & E-Wallets",
            items: [
                "GoTyme Bank",
                "MariBank (formerly SeaBank)",
                "Maya Bank",
                "Tonik Bank",
                "UNO Digital Bank",
                "UnionDigital Bank",
                "Overseas Filipino Bank (OFBank)",
                "GCash",
                "Maya Wallet",
                "ShopeePay",
                "GrabPay",
                "Lazada Wallet",
                "Coins.ph",
                "PayPal",
                "Wise",
                "HelloMoney"
            ]
        },
        { items: ["Other"] }
    ]);

    // --- Account cards ---
    function createAccountCard(account) {
        const card = document.createElement("article");
        card.className = "bank-card";
        const name = createTextElement("h4", account.Name, "bank-name");
        const vendor = createTextElement("p", account.Vendor || "", "bank-vendor");
        const label = createTextElement("p", "Available balance", "bank-balance-label");
        const balance = createTextElement("p", formatPesoAmount(Number(account.Balance)), "bank-balance");
        card.append(name);
        if (vendor.textContent && !isCashAccount(account)) card.appendChild(vendor);
        card.append(label, balance);
        return card;
    }

    async function renderAccounts() {
        const { data: accounts, error: accountError } = await db
            .from("BankAccounts")
            .select("BankAccountID,Name,Vendor,Balance")
            .eq("UserID", user.id)
            .order("Name");
        if (accountError) throw accountError;
        cashToggle.disabled = accounts.some(isCashAccount);
        if (cashToggle.disabled && !modal.hidden) {
            cashToggle.checked = false;
            cashState.textContent = "Already registered";
            if (nameInput.disabled) updateCashFields();
        }
        const total = accounts.reduce((sum, account) => sum + Number(account.Balance), 0);
        if (totalBalance) totalBalance.textContent = formatPesoAmount(total);
        content.replaceChildren();

        if (accounts.length === 0) {
            const empty = document.createElement("div");
            empty.className = "banks-empty-state";
            empty.innerHTML = `
                <div class="banks-empty-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M3 10h18M5 10V7l7-4 7 4v3M5 10v9m4-9v9m6-9v9m4-9v9M3 21h18"/>
                    </svg>
                </div>
                <h4>No E-Wallets Yet</h4>
                <p>Add your banks and e-wallets to easily view and manage your available balances in one place.</p>
            `;
            content.appendChild(empty);
            return;
        }

        const grid = document.createElement("div");
        grid.className = "banks-grid";
        for (const account of accounts) grid.appendChild(createAccountCard(account));
        content.appendChild(grid);
    }

    // --- Add account dialog ---
    function updateCashFields() {
        const cash = cashToggle.checked;
        cashState.textContent = cashToggle.disabled ? "Already registered" : cash ? "On" : "Off";
        nameInput.disabled = vendorInput.disabled = cash;
        nameInput.value = cash ? "Cash" : nameInput.dataset.bankValue || "";
        vendorInput.value = cash ? "Cash" : vendorInput.dataset.bankValue || "";
    }

    cashToggle.addEventListener("change", function () {
        if (cashToggle.checked) {
            nameInput.dataset.bankValue = nameInput.value;
            vendorInput.dataset.bankValue = vendorInput.value;
        }
        balanceInput.value = "";
        updateCashFields();
        (cashToggle.checked ? balanceInput : nameInput).focus();
    });

    function closeModal() {
        if (saveButton.disabled) return;
        closeDialog(modal, addButton);
    }

    addButton.addEventListener("click", function () {
        form.reset();
        delete nameInput.dataset.bankValue;
        delete vendorInput.dataset.bankValue;
        updateCashFields();
        operationId = createOperationId();
        showDialog(modal);
        nameInput.focus();
    });
    closeButton.addEventListener("click", closeModal);
    cancelButton.addEventListener("click", closeModal);
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !modal.hidden && !isMessageOpen()) closeModal();
    });

    // Check the input, prevent duplicate names and save the opening balance.
    form.addEventListener("submit", async function (event) {
        event.preventDefault();
        if (saveButton.disabled) return;
        const cash = cashToggle.checked;
        const name = cash ? "Cash" : nameInput.value.trim();
        const vendor = cash ? "Cash" : getBankVendor();
        if (!cash && name.toLowerCase() === "cash") {
            await showMessage("warning", "Cash is reserved", "Use the Cash toggle to register cash on hand.");
            return;
        }
        const balanceValue = balanceInput.value;
        const balance = Number(balanceValue);
        const balanceCents = toCents(balance);
        if (
            !name ||
            !vendor ||
            !balanceValue ||
            !Number.isFinite(balance) ||
            balance < 0 ||
            hasExtraDecimals(balance)
        ) {
            await showMessage(
                "warning",
                "Check account details",
                cash ? "Enter your cash on hand, zero or more, with up to two decimal places." :
                    "Enter a name, select a vendor, and enter a balance of zero or more with up to two decimal places."
            );
            return;
        }

        setButtonLoading(saveButton, true, "Saving...");
        try {
            if (!await confirmTransactionSession(user.id)) return;
            const { data: accountNames, error: namesError } = await db
                .from("BankAccounts")
                .select("Name")
                .eq("UserID", user.id);
            if (namesError) throw namesError;
            if (
                (accountNames || []).some(
                    account => String(account.Name).trim().toLowerCase() === name.toLowerCase()
                )
            ) {
                await showFormProblem(
                    {
                        fieldId: cash ? "bankCashToggle" : "bankName",
                        title: "Account name already exists",
                        message: cash ? "An account named Cash already exists." :
                            "Choose a different name. Account names must be unique for your account."
                    },
                    "warning"
                );
                return;
            }

            // The database saves the account and its initial transaction together.
            const { error: saveError } = await db.rpc("create_bank_account", {
                p_name: name,
                p_vendor: vendor,
                p_balance: balanceCents / 100,
                p_date: getTodayDate(),
                p_operation_id: operationId
            });
            if (saveError) throw saveError;
        } catch (saveError) {
            logError("SAVE BANK ACCOUNT", saveError);
            await showMessage(
                "error",
                "Account not saved",
                saveError.message || "The account could not be saved."
            );
            return;
        } finally {
            setButtonLoading(saveButton, false);
        }
        closeModal();
        try {
            await renderAccounts();
        } catch (error) {
            logError("REFRESH BANK ACCOUNTS", error);
            await showMessage("warning", "Account saved", "Refresh the page to see the new account.");
        }
    });

    // Import this user's accounts from local storage once, before the first load.
    async function importLegacyAccounts() {
        if (localStorage.getItem(migratedKey)) return;
        const legacy = JSON.parse(localStorage.getItem(storageKey) || "[]");

        if (Array.isArray(legacy) && legacy.length) {
            const accounts = legacy
                .filter(
                    account =>
                        account &&
                        typeof account.name === "string" &&
                        Number.isFinite(Number(account.balance)) &&
                        Number(account.balance) >= 0
                )
                .map(account => ({
                    Name: account.name.trim(),
                    Balance: Number(account.balance)
                }));
            const { error } = await db.from("BankAccounts").insert(accounts);
            if (error) throw error;
        }

        localStorage.setItem(migratedKey, "true");
    }

    try {
        await importLegacyAccounts();
        await renderAccounts();
    } catch (loadError) {
        logError("LOAD BANK ACCOUNTS", loadError);
        content.textContent =
            "Unable to load bank accounts. Apply Database/loans_migration.sql and try again.";
    }
}

// Start after the page elements are ready.
document.addEventListener("DOMContentLoaded", setupBanksPage);
