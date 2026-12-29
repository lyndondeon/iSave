// iSave v1.3.0 | Sample transactions live only for the lifetime of this page.
// Use the same centavo amounts and local calendar dates as the payment screens.
function previewAmount(value) {
    const text = value.trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) return null;
    const cents = toCents(text.replaceAll(",", ""));
    return cents <= 99999999999999 ? cents : null;
}

function createTransactionPreview(today, empty = false) {
    function dueIn(days) {
        const date = new Date(today + "T00:00:00");
        date.setDate(date.getDate() + days);
        return localDateKey(date);
    }

    function loan(name, vendor, days, monthly, months) {
        const first = dueIn(days);
        const installments = [];
        for (let index = 0; index < months; index++) {
            const month = new Date(first + "T00:00:00");
            month.setMonth(month.getMonth() + index, 1);
            const due = localDateKey(monthlyBillDueDate(first, month));
            installments.push({ due, amount: toCents(monthly) });
        }
        return { name, vendor, monthly: toCents(monthly), installments };
    }

    const accounts = [{ name: "BDO Payroll", balance: toCents(24000) }];
    const bills = [];
    const loans = [];
    const goals = [];
    if (!empty) {
        accounts.push(
            { name: "BPI Savings", balance: toCents(18500) },
            { name: "GCash", balance: toCents(4350) }
        );
        bills.push(
            { name: "Home internet", vendor: "PLDT", category: "Internet Bill", due: today, amount: toCents(1699) },
            { name: "Electricity", vendor: "Meralco", category: "Electricity Bill", due: dueIn(1), amount: null },
            { name: "Water", vendor: "Maynilad", category: "Water Bill", due: dueIn(5), amount: null },
            { name: "Rent", vendor: "Apartment", category: "Rent", due: dueIn(7), amount: toCents(8000) }
        );
        loans.push(
            loan("Laptop loan", "Home Credit", 0, 2400, 6),
            loan("Personal loan", "BDO", 7, 3500, 4),
            loan("Motorcycle loan", "BPI", 12, 4200, 8)
        );
        goals.push(
            { name: "Emergency fund", category: "Emergency", due: today, amount: toCents(2000),
                saved: toCents(26000), target: toCents(50000) },
            { name: "Japan trip", category: "Travel", due: dueIn(2), amount: toCents(3000),
                saved: toCents(45000), target: toCents(60000) },
            { name: "New laptop", category: "Gadgets", due: dueIn(7), amount: null,
                saved: toCents(12000), target: toCents(40000) }
        );
    }

    // Check both sides before changing any sample balance or outstanding payment.
    function record({ from, to, amount, fee = 0, item, installment }) {
        const source = accounts.find(account => account.name === from);
        const destination = accounts.find(account => account.name === to);
        if ((from && !source) || (to && !destination)) return "Select a registered account.";
        if (source && source === destination) return "Choose two different accounts.";
        if (!Number.isSafeInteger(amount) || amount <= 0) return "Enter an amount greater than ₱0.00.";
        if (!Number.isSafeInteger(fee) || fee < 0) return "Enter a valid withdrawal fee.";
        if (source && source.balance < amount + fee) return "The selected account has insufficient funds.";
        if (destination && destination.balance + amount > 99999999999999) return "The resulting balance is too large.";
        if (loans.includes(item)) {
            if (!item.installments.includes(installment) || amount > installment.amount) {
                return "The payment exceeds the remaining installment.";
            }
            installment.amount -= amount;
            item.installments = item.installments.filter(entry => entry.amount > 0);
        } else if (goals.includes(item)) {
            if (amount > item.target - item.saved) return "The contribution exceeds the remaining target.";
            item.saved += amount;
            const month = new Date(item.due + "T00:00:00");
            month.setMonth(month.getMonth() + 1, 1);
            item.firstDue ??= item.due;
            item.due = localDateKey(monthlyBillDueDate(item.firstDue, month));
        } else if (bills.includes(item)) {
            if (item.paid) return "This bill has already been paid.";
            item.paid = true;
        }
        if (source) source.balance -= amount + fee;
        if (destination) destination.balance += amount;
        return null;
    }

    return { accounts, bills, loans, goals, record };
}
