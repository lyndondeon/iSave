// Shared controls. Each page owns its own list and active/archived state.
function setupArchiveView(label, render) {
    const toggle = document.getElementById("archiveView");
    const content = document.querySelector(".loans-content");
    const heading = content.querySelector(".loan-panel:last-child h3");
    const original = heading.textContent;
    const caption = heading.nextElementSibling;
    const subtitle = caption.textContent;
    toggle.addEventListener("click", () => {
        const archived = content.classList.toggle("show-archive");
        toggle.setAttribute("aria-pressed", archived);
        toggle.textContent = archived ? "Back to active" : "Archive";
        heading.textContent = archived ? label + " Archive" : original;
        caption.textContent = archived ? "Closed records and reasons for closing" : subtitle;
        render(archived);
    });
}

function viewButton(label, open) {
    const button = createTextElement("button", label, "button button-secondary view-item");
    button.type = "button";
    button.addEventListener("click", () => open(button));
    return button;
}

function archiveDetails(card, startLabel, start, closed, reason) {
    const list = document.createElement("dl");
    list.className = "archive-details";
    for (const [label, value] of [[startLabel, formatDate(start)], ["Closed date", formatDate(closed)], ["Reason for closing", reason]]) {
        list.append(createTextElement("dt", label), createTextElement("dd", value || "Not recorded"));
    }
    card.appendChild(list);
}

// Use a native dialog above the existing form to keep focus and Escape inside it.
function requestArchive(kind, id, name, userId, close, refresh, complete = false) {
    if (document.getElementById("archiveDialog")) return;
    const dialog = document.createElement("dialog");
    dialog.id = "archiveDialog";
    dialog.className = "transaction-modal";
    dialog.setAttribute("aria-labelledby", "archiveTitle");
    dialog.innerHTML = `
        <form class="transaction-form">
            <div class="modal-header"><div>
                <h2 id="archiveTitle">Reason for Closing</h2><p></p>
            </div></div>
            <div class="form-body">
                <div class="form-group full-width">
                    <label for="closingReason">Reason</label>
                    <textarea id="closingReason" class="input" maxlength="500" required></textarea>
                </div>
                <p class="form-group full-width field-hint" role="alert" hidden></p>
            </div>
            <div class="modal-actions">
                <button type="button" class="button button-secondary">Cancel</button>
                <button type="submit" class="button button-primary">Archive</button>
            </div>
        </form>`;
    document.body.appendChild(dialog);
    const reason = dialog.querySelector("textarea");
    const errorText = dialog.querySelector("[role=alert]");
    const submit = dialog.querySelector("[type=submit]");
    const cancel = dialog.querySelector("[type=button]");
    dialog.querySelector(".modal-header p").textContent = "Archive " + name + "? This will stop future reminders.";
    if (complete) {
        dialog.querySelector("h2").textContent = "Complete Goal";
        reason.disabled = true;
        reason.parentElement.hidden = true;
    }
    cancel.onclick = () => dialog.close();
    dialog.oncancel = event => {
        if (submit.disabled) event.preventDefault();
    };
    dialog.onclose = () => dialog.remove();
    dialog.querySelector("form").onsubmit = async event => {
        event.preventDefault();
        if (submit.disabled) return;
        if (!complete && !reason.value.trim()) {
            reason.focus();
            errorText.hidden = false;
            errorText.textContent = "Enter a reason for closing.";
            return;
        }
        cancel.disabled = true;
        setButtonLoading(submit, true, "Closing...");
        try {
            const session = await db.auth.getUser();
            if (session.data.user?.id !== userId) throw new Error("Session changed. Sign in again.");
            const { error } = await db.rpc("archive_item", {
                p_kind: kind, p_id: id, p_reason: complete ? null : reason.value.trim()
            });
            if (error) throw error;
        } catch (error) {
            errorText.hidden = false;
            errorText.textContent = error.message || "Could not archive this record.";
            cancel.disabled = false;
            setButtonLoading(submit, false);
            return;
        }
        dialog.close();
        close();
        try {
            await refresh();
        } catch {
            await showMessage("warning", "Archived", "Refresh the page to reload your records.");
        }
    };
    dialog.showModal();
}
