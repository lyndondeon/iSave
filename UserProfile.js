// iSave | User Profile

const companyTypes = [
    "Information Technology", "Banking & Finance", "Education", "Healthcare",
    "Manufacturing", "Retail & Trade", "Other"
];

const workTypes = [
    "Software Development", "Accounting & Finance", "Customer Support", "Human Resources",
    "Operations", "Sales & Marketing", "Other"
];

// --- UsersTable | Only read profile fields. Credentials belong to Supabase Auth. ---
const profileColumns = {
    firstName: "FirstName",
    middleName: "MiddleName",
    lastName: "LastName",
    nickname: "Nickname",
    birthday: "Birthday",
    company: "Company",
    companyType: "NatureOfCompany",
    position: "Position",
    workType: "NatureOfWork",
    salaryGrade: "SalaryGrade",
    username: "Username",
    email: "Email"
};
const profileSelect = [...Object.values(profileColumns), "UseFirstName"].join(",");

function profileDetails(row, user) {
    const details = {};
    for (const [name, column] of Object.entries(profileColumns)) {
        details[name] = row[column] || "";
    }
    details.useFirstName = row.UseFirstName === true;
    if (details.useFirstName) details.nickname = details.firstName;
    details.email = user.email || details.email;
    return details;
}

function profileComplete(details) {
    const required = ["firstName", "lastName", "nickname", "company", "position", "username", "email"];
    return required.every(name => details[name].trim()) && profileAge(details.birthday) !== "" &&
        companyTypes.includes(details.companyType) && workTypes.includes(details.workType);
}

// Only send changed fields. Never write defaults on login or when opening a profile.
function profileChanges(row, values) {
    const changes = {};
    for (const [name, column] of Object.entries(profileColumns)) {
        if (name === "email") continue;
        if (values[name] !== (row[column] || "").trim()) changes[column] = values[name] || null;
    }
    if (row.UseFirstName !== values.useFirstName) changes.UseFirstName = values.useFirstName;
    if (changes.Birthday) changes.Age = profileAge(changes.Birthday);
    return changes;
}

async function getProfileOwner(userId) {
    const { data, error } = await db.auth.getUser();
    if (error) throw error;
    if (data.user?.id !== userId) throw new Error("Your session changed. Please log in again.");
    return data.user;
}

// Check the registered password without replacing the active browser session.
async function verifyProfilePassword(owner, password) {
    const check = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: {
            storageKey: "isave-profile-check",
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false
        }
    });
    const { data, error } = await check.auth.signInWithPassword({ email: owner.email, password });
    if (error) throw error;
    try {
        if (data.user?.id !== owner.id) throw new Error("Your session changed. Please log in again.");
    } finally {
        await check.auth.signOut({ scope: "local" });
    }
}

function profileProblem(error) {
    if (error.code === "invalid_credentials") return "Incorrect password. Please try again.";
    if (error.code === "23505") return "That username or email is already in use.";
    if (error.code === "PGRST116") return "Your profile couldn't be found. Please log in again.";
    return getCommonProblem(error)?.message || error.message || "Please try again.";
}

// --- Shared dialog for all pages with a topbar ---
function createProfileModal() {
    const overlay = document.createElement("div");
    overlay.id = "profileModal";
    overlay.className = "modal-overlay";
    overlay.hidden = true;

    const icons = {
        Personal: '<circle cx="12" cy="7" r="4"/><path d="M4.5 21v-2.4a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5V21"/>',
        Company: '<rect x="2" y="7" width="20" height="14" rx="2.4"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M2 12a26 26 0 0 0 20 0M12 12v3"/>',
        Account: '<rect x="4" y="10" width="16" height="12" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v2"/>',
        edit: '<path d="M14 5l5 5M4 16 16.5 3.5a2.8 2.8 0 0 1 4 4L8 20l-5 1z"/>',
        date: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M8 14h.2M12 14h.2M16 14h.2M8 17h.2M12 17h.2"/>'
    };

    function icon(name, size = 16) {
        return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
    }

    function tab(name) {
        return `<button type="button" role="tab" id="tab${name}" aria-controls="panel${name}">
            ${icon(name)}<span>${name}<span class="tab-suffix"> Details</span></span>
        </button>`;
    }

    function passwordField(name, label, placeholder, fullWidth = false) {
        return `<div class="form-group ${fullWidth ? "full-width" : ""}">
            <label for="profile-${name}">${label}</label>
            <div class="password-field">
                <input class="input" id="profile-${name}" name="${name}" type="password" required
                    autocomplete="${name === "currentPassword" ? "current-password" : "new-password"}" placeholder="${placeholder}" />
                <button type="button" id="toggle-${name}" aria-label="Show password">SHOW</button>
            </div>
        </div>`;
    }

    // The template contains only fixed labels. User values are assigned to the inputs below.
    overlay.innerHTML = `
        <div class="transaction-modal profile-modal" role="dialog" aria-modal="true" aria-labelledby="profileTitle">
            <div class="modal-header">
                <div>
                    <h2 id="profileTitle">User Profile</h2>
                    <p id="profileHint" aria-live="polite"></p>
                </div>
                <button type="button" class="button button-secondary profile-edit" id="editProfile">
                    ${icon("edit")}Edit
                </button>
            </div>

            <div class="profile-tabs" role="tablist" aria-label="User Profile">
                ${tab("Personal")}
                ${tab("Company")}
                ${tab("Account")}
            </div>

            <form id="profileForm" class="transaction-form" autocomplete="off" novalidate>
                <!-- Personal Details -->
                <div class="form-body" role="tabpanel" id="panelPersonal" aria-labelledby="tabPersonal">
                    <div class="form-group profile-name">
                        <label for="profileFirstName">First Name</label>
                        <input class="input" id="profileFirstName" name="firstName" type="text" required />
                    </div>
                    <div class="form-group profile-name">
                        <label for="profileMiddleName">Middle Name <small>(Optional)</small></label>
                        <input class="input" id="profileMiddleName" name="middleName" type="text" placeholder="Middle name" />
                    </div>
                    <div class="form-group profile-name">
                        <label for="profileLastName">Last Name</label>
                        <input class="input" id="profileLastName" name="lastName" type="text" required />
                    </div>
                    <div class="form-group full-width">
                        <div class="date-label-row">
                            <label for="profileNickname">Nickname</label>
                            <label class="profile-nickname">
                                <input type="checkbox" name="useFirstName" /> First Name as Nickname
                            </label>
                        </div>
                        <input class="input" id="profileNickname" name="nickname" type="text" placeholder="Enter your nickname" required />
                    </div>
                    <div class="form-group profile-birthday">
                        <label for="profileBirthday">Birthday</label>
                        <div class="profile-icon-field">
                            <input class="input" id="profileBirthday" name="birthday" type="date" required />
                            ${icon("date", 17)}
                        </div>
                    </div>
                    <div class="form-group profile-age">
                        <label for="profileAge">Age</label>
                        <div class="profile-icon-field">
                            <input class="input" id="profileAge" name="age" type="text" readonly />
                            ${icon("Account", 17)}
                        </div>
                    </div>
                </div>

                <!-- Company Details -->
                <div class="form-body" role="tabpanel" id="panelCompany" aria-labelledby="tabCompany" hidden>
                    <div class="form-group">
                        <label for="profileCompany">Company Name</label>
                        <input class="input" id="profileCompany" name="company" type="text" required />
                    </div>
                    <div class="form-group">
                        <label for="profileCompanyType">Nature of Company</label>
                        <input class="input" id="profileCompanyType" name="companyType" type="text" role="combobox"
                            aria-expanded="false" aria-autocomplete="list" placeholder="Select industry" required />
                    </div>
                    <div class="form-group">
                        <label for="profilePosition">Position</label>
                        <input class="input" id="profilePosition" name="position" type="text" required />
                    </div>
                    <div class="form-group">
                        <label for="profileWorkType">Nature of Work</label>
                        <input class="input" id="profileWorkType" name="workType" type="text" role="combobox"
                            aria-expanded="false" aria-autocomplete="list" placeholder="Select type of work" required />
                    </div>
                    <div class="form-group full-width">
                        <label for="profileSalaryGrade">Salary Grade <small>(Optional)</small></label>
                        <input class="input" id="profileSalaryGrade" name="salaryGrade" type="text" placeholder="Enter salary grade" />
                    </div>
                </div>

                <!-- Account Details -->
                <div class="form-body" role="tabpanel" id="panelAccount" aria-labelledby="tabAccount" hidden>
                    <div class="form-group full-width">
                        <label for="profileUsername">Username</label>
                        <input class="input" id="profileUsername" name="username" type="text" required />
                    </div>
                    <div class="form-group full-width">
                        <label for="profileEmail">Email</label>
                        <input class="input" id="profileEmail" name="email" type="email" required />
                    </div>
                    ${passwordField("password", "Password", "Enter password")}
                    ${passwordField("confirmPassword", "Confirm Password", "Re-enter password")}
                </div>

                <div class="modal-actions">
                    <button type="button" id="backProfile" class="button button-primary">Back</button>
                    <button type="submit" id="saveProfile" class="button button-primary">Save</button>
                </div>
            </form>
        </div>

        <!-- Password confirmation -->
        <div class="transaction-modal profile-modal profile-verify" role="dialog" aria-modal="true"
            aria-labelledby="verifyTitle" hidden>
            <div class="modal-header">
                <div class="profile-lock">${icon("Account", 22)}</div>
                <div>
                    <h2 id="verifyTitle">Confirm your password</h2>
                    <p>Enter your current password to edit your profile.</p>
                </div>
            </div>
            <form id="profileVerify" class="transaction-form" autocomplete="off" novalidate>
                <div class="form-body">
                    ${passwordField("currentPassword", "Current Password", "Enter your password", true)}
                </div>
                <div class="modal-actions">
                    <button type="button" class="button button-secondary" id="backVerify">Back</button>
                    <button type="submit" class="button button-primary" id="verifyPassword" disabled>Verify</button>
                </div>
            </form>
        </div>
    `;
    document.body.appendChild(overlay);
    return overlay;
}

// Show field errors after the user leaves a field.
function profileError(input, message) {
    const group = input.closest(".form-group");
    let error = group.querySelector(".profile-error");
    if (!message) {
        error?.remove();
        input.removeAttribute("aria-invalid");
        input.removeAttribute("aria-describedby");
        return;
    }

    if (!error) {
        error = createTextElement("div", "", "profile-error");
        error.id = input.id + "Error";
        error.setAttribute("role", "alert");
        group.appendChild(error);
    }
    error.textContent = message;
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", error.id);
}

// --- Connect the topbar, profile form and password confirmation ---
function setupUserProfile(user) {
    const avatar = document.getElementById("userAvatar");
    if (!avatar || document.getElementById("profileModal")) return;

    const overlay = createProfileModal();
    const app = document.querySelector(".app");
    const form = document.getElementById("profileForm");
    const fields = form.elements;
    const inputs = Array.from(form.querySelectorAll(".input"));
    const hint = document.getElementById("profileHint");
    const edit = document.getElementById("editProfile");
    const back = document.getElementById("backProfile");
    const save = document.getElementById("saveProfile");
    const tabList = overlay.querySelector(".profile-tabs");
    const tabs = Array.from(tabList.querySelectorAll("button"));
    const panels = form.querySelectorAll('[role="tabpanel"]');
    const verifyForm = document.getElementById("profileVerify");
    const currentPassword = verifyForm.elements.currentPassword;
    const verify = document.getElementById("verifyPassword");
    const backVerify = document.getElementById("backVerify");
    const details = form.closest(".profile-modal");
    const confirmation = verifyForm.closest(".profile-modal");
    const savedFields = Object.keys(profileColumns);
    const dropdown = { maxHeight: 264, showSelection: true };
    const companyType = setupSearchableDropdown(fields.companyType, [{ items: companyTypes }], dropdown);
    const workType = setupSearchableDropdown(fields.workType, [{ items: workTypes }], dropdown);

    let row;
    let profile;
    let complete = false;
    let viewing = false;
    let activeTab = 0;
    let manualNickname = "";

    for (const input of [fields.password, fields.confirmPassword, currentPassword]) {
        setupPasswordToggle(input.id, "toggle-" + input.name);
    }

    function resetPassword(input, value = "") {
        const toggle = document.getElementById("toggle-" + input.name);
        input.type = "password";
        input.value = value;
        toggle.textContent = "SHOW";
        toggle.setAttribute("aria-label", "Show password");
        toggle.hidden = input.readOnly;
    }

    function updateUserInfo() {
        const firstName = profile?.firstName.trim() || user.user_metadata?.firstName || "";
        const nickname = profile?.nickname.trim() || firstName;
        const label = document.getElementById("userNickname");
        const welcome = document.getElementById("welcomeTitle");
        label.textContent = nickname;
        label.hidden = !nickname;
        if (welcome) {
            const name = welcome.hasAttribute("data-use-nickname") ? nickname : firstName;
            welcome.textContent = name ? `Welcome back, ${name}!` : "Welcome back!";
        }
        avatar.textContent = (firstName || user.email || "U").charAt(0).toUpperCase();
    }

    function displayProfile(data) {
        row = data;
        profile = profileDetails(row, user);
        complete = profileComplete(profile);
        updateUserInfo();
    }

    async function loadProfile() {
        avatar.disabled = true;
        try {
            if (!user.id || !db) throw new Error("Log in to open your profile.");
            const { data, error } = await db.from("UsersTable").select(profileSelect)
                .eq("UserID", user.id).single();
            if (error) throw error;
            displayProfile(data);
        } finally {
            avatar.disabled = false;
        }
    }

    // Tabs also work with the arrow, Home and End keys.
    function selectTab(index) {
        tabList.style.setProperty("--tab", index);
        const direction = Math.sign(index - activeTab);
        panels[index].style.setProperty("--slide", direction * 18 + "px");
        tabs.forEach(function (tab, i) {
            tab.setAttribute("aria-selected", String(i === index));
            tab.tabIndex = i === index ? 0 : -1;
            panels[i].hidden = i !== index;
        });
        panels[index].scrollTop = 0;
        activeTab = index;
    }

    tabs.forEach((tab, index) => tab.addEventListener("click", () => selectTab(index)));
    tabList.addEventListener("keydown", function (event) {
        let index = activeTab;
        if (event.key === "ArrowRight") index = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft") index = (index + tabs.length - 1) % tabs.length;
        else if (event.key === "Home") index = 0;
        else if (event.key === "End") index = tabs.length - 1;
        else return;
        event.preventDefault();
        selectTab(index);
        tabs[index].focus();
    });

    // --- Validate all three tabs, including the ones that aren't visible ---
    function fieldProblem(input) {
        if (input === fields.nickname && fields.useFirstName.checked) return "";
        if (input === fields.nickname && !input.value.trim()) return "Enter a nickname or use your first name.";
        if (input.required && !input.value.trim()) return "This field is required.";
        if (input === fields.birthday && fields.age.value === "") return "Enter a valid birthday that isn't in the future.";
        if (input === fields.companyType && !companyType()) return "Select an industry from the list.";
        if (input === fields.workType && !workType()) return "Select a type of work from the list.";
        if (input === fields.email && (!input.validity.valid || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.value))) {
            return "Enter a valid email address.";
        }
        if (complete && input === fields.password && input.value && input.value.length < 8) {
            return "Use at least 8 characters.";
        }
        if (input === fields.confirmPassword && input.value !== fields.password.value) return "Passwords don't match.";
        return "";
    }

    function updateForm() {
        const useFirstName = fields.useFirstName.checked;
        fields.nickname.readOnly = viewing || useFirstName;
        fields.nickname.required = !useFirstName;
        if (useFirstName) fields.nickname.value = fields.firstName.value.trim();
        fields.age.value = profileAge(fields.birthday.value);

        if (viewing) {
            hint.textContent = profile.email;
            return;
        }

        let valid = true;
        for (const input of inputs) {
            const problem = fieldProblem(input);
            if (problem) valid = false;
            if (input.hasAttribute("aria-invalid")) profileError(input, problem);
        }
        save.disabled = !valid;
        if (complete) hint.textContent = "Update your details and save your changes.";
        else hint.textContent = valid ? "All required fields are complete." : "Complete all three tabs to save your profile.";
    }

    fields.useFirstName.addEventListener("change", function () {
        if (!this.checked) {
            fields.nickname.value = manualNickname;
            fields.nickname.focus();
        }
    });
    fields.nickname.addEventListener("input", function () {
        manualNickname = this.value;
    });
    form.addEventListener("input", updateForm);
    form.addEventListener("change", updateForm);
    form.addEventListener("focusout", function (event) {
        if (!viewing && inputs.includes(event.target)) {
            profileError(event.target, fieldProblem(event.target));
            if (event.target === fields.password && fields.confirmPassword.value) {
                profileError(fields.confirmPassword, fieldProblem(fields.confirmPassword));
            }
        }
    });

    function showDetails(readOnly) {
        viewing = readOnly;
        details.hidden = false;
        confirmation.hidden = true;
        edit.hidden = !viewing;
        back.hidden = !viewing;
        save.hidden = viewing;
        fields.useFirstName.disabled = viewing;
        for (const input of inputs) {
            input.readOnly = viewing || input === fields.age;
            profileError(input, "");
        }
        for (const input of [fields.companyType, fields.workType]) {
            if (viewing) input.removeAttribute("role");
            else input.setAttribute("role", "combobox");
        }
        // First save confirms the login password. Editing never pre-fills it.
        fields.password.required = fields.confirmPassword.required = !complete;
        fields.password.autocomplete = complete ? "new-password" : "current-password";
        fields.password.placeholder = complete ? "New password (optional)" : "Current password";
        fields.confirmPassword.placeholder = complete ? "Confirm new password" : "Re-enter current password";
        resetPassword(fields.password, viewing ? "••••••••••••" : "");
        resetPassword(fields.confirmPassword, viewing ? "••••••••••••" : "");
        resetPassword(currentPassword);
        updateForm();
    }

    async function openProfile() {
        if (!profile) {
            try {
                await loadProfile();
            } catch (error) {
                await showMessage("error", "Profile unavailable", profileProblem(error));
                return;
            }
        }
        for (const name of savedFields) {
            fields[name].value = profile[name];
        }
        fields.birthday.max = getTodayDate();
        fields.useFirstName.checked = profile.useFirstName;
        manualNickname = fields.useFirstName.checked ? "" : fields.nickname.value;
        activeTab = 0;
        selectTab(0);
        showDetails(complete);
        app.inert = true;
        showDialog(overlay);
        if (viewing) tabs[0].focus();
        else (fields.firstName.value ? fields.nickname : fields.firstName).focus({ preventScroll: true });
    }

    function closeProfile() {
        form.reset();
        resetPassword(fields.password);
        resetPassword(fields.confirmPassword);
        resetPassword(currentPassword);
        app.inert = false;
        closeDialog(overlay, avatar);
    }

    // Only Back or a successful save can dismiss the profile.
    avatar.addEventListener("click", openProfile);
    back.addEventListener("click", closeProfile);
    edit.addEventListener("click", function () {
        details.hidden = true;
        confirmation.hidden = false;
        resetPassword(currentPassword);
        profileError(currentPassword, "");
        verify.disabled = true;
        currentPassword.focus();
    });
    backVerify.addEventListener("click", function () {
        showDetails(true);
        edit.focus();
    });
    currentPassword.addEventListener("input", function () {
        verify.disabled = !this.value;
        profileError(this, "");
    });

    verifyForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        if (verify.disabled || !viewing || confirmation.hidden) return;
        verify.disabled = true;
        verifyForm.inert = true;
        try {
            const owner = await getProfileOwner(user.id);
            await verifyProfilePassword(owner, currentPassword.value);
            showDetails(false);
            if (activeTab === 0 && !fields.useFirstName.checked) fields.nickname.focus();
            else tabs[activeTab].focus();
        } catch (error) {
            profileError(currentPassword, profileProblem(error));
        } finally {
            verifyForm.inert = false;
            verify.disabled = !currentPassword.value;
            if (!confirmation.hidden) currentPassword.select();
        }
    });

    // Update only the signed-in user's existing row. No inserts or automatic backfills.
    async function saveChanges(changes) {
        if (!Object.keys(changes).length) return;
        const { data, error } = await db.from("UsersTable").update(changes)
            .eq("UserID", user.id).select(profileSelect).single();
        if (error) throw error;
        displayProfile(data);
    }

    form.addEventListener("submit", async function (event) {
        event.preventDefault();
        if (viewing || details.hidden || form.inert) return;
        updateForm();
        if (save.disabled) return;

        const values = { useFirstName: fields.useFirstName.checked };
        for (const name of savedFields) values[name] = fields[name].value.trim();
        values.companyType = companyType();
        values.workType = workType();

        form.inert = true;
        save.disabled = true;
        let profileSaved = false;
        try {
            const owner = await getProfileOwner(user.id);
            if (!complete) await verifyProfilePassword(owner, fields.password.value);

            // Auth owns login changes. Never treat a first-time confirmation as a new password.
            const account = {};
            if (values.email !== profile.email && values.email !== owner.email) account.email = values.email;
            if (complete && fields.password.value) account.password = fields.password.value;

            const changes = profileChanges(row, values);
            if (owner.email && owner.email !== row.Email) changes.Email = owner.email;
            user = owner;
            await saveChanges(changes);
            profileSaved = Object.keys(changes).length > 0;

            let pendingEmail = false;
            if (Object.keys(account).length) {
                await getProfileOwner(user.id);
                const { data, error } = await db.auth.updateUser(account);
                if (error) throw error;
                if (data.user?.id !== owner.id) throw new Error("Your session changed. Please log in again.");
                user = data.user;
                // A pending email is not the user's verified login address.
                pendingEmail = Boolean(account.email && user.email !== account.email);
                if (user.email && user.email !== row.Email) await saveChanges({ Email: user.email });
            }
            closeProfile();
            if (pendingEmail) {
                await showMessage("info", "Confirm your email", "Check your email to finish changing your login address.");
            }
        } catch (error) {
            if (profileSaved) {
                closeProfile();
                await showMessage("warning", "Profile saved", "Check your account details. " + profileProblem(error));
            } else if (error.code === "invalid_credentials") {
                selectTab(2);
                profileError(fields.password, profileProblem(error));
            } else {
                await showMessage("error", "Profile not saved", profileProblem(error));
            }
        } finally {
            form.inert = false;
            save.disabled = false;
        }
    });

    // A restored page may belong to an earlier sign-in.
    window.addEventListener("pageshow", function (event) {
        if (event.persisted) window.location.reload();
    });
    // Fall back to the registration name on a failed request. The avatar retries it.
    loadProfile().catch(function (error) {
        updateUserInfo();
        if (user.id) logError("LOAD PROFILE", error);
    });
}
