// iSave | Create Account

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// --- Check the form before sending it ---
// Returns { fieldId, title, message } if something is wrong,
// or null if everything is fine.
function validateAccount(account) {
    // Find the first empty field
    for (const fieldId in account) {
        if (fieldId !== "age" && account[fieldId] === "") {
            return {
                fieldId,
                title: "Missing information",
                message: "Please complete all required fields."
            };
        }
    }

    if (!Number.isInteger(account.age) || account.age < 1 || account.age > 120) {
        return {
            fieldId: "birthday",
            title: "Invalid birthday",
            message: "Enter a birthday that makes your age between 1 and 120."
        };
    }

    if (!EMAIL_PATTERN.test(account.email)) {
        return {
            fieldId: "email",
            title: "Invalid email",
            message: "Enter a valid email address, like juan@email.com."
        };
    }

    if (account.password.length < 8) {
        return {
            fieldId: "password",
            title: "Password too short",
            message: "Your password needs at least 8 characters."
        };
    }

    if (account.password !== account.confirmPassword) {
        return {
            fieldId: "confirmPassword",
            title: "Passwords don't match",
            message: "Re-type your password so both fields are the same."
        };
    }

    return null;
}

// --- Check if the username is already used ---
async function isUsernameTaken(username) {
    const { data, error } = await db
        .from("UsersTable")
        .select("Username")
        .eq("Username", username)
        .limit(1);

    if (error) throw error;

    // At least one row found = username is taken
    return data.length > 0;
}

// --- Turn a Supabase sign-up error into a clear message ---
function getSignUpProblem(error) {
    const code = error?.code ?? "";
    const message = (error?.message ?? "").toLowerCase();

    // DUPLICATE EMAIL
    if (
        code === "user_already_exists" ||
        code === "email_exists" ||
        message.includes("already registered")
    ) {
        return {
            fieldId: "email",
            title: "Email already registered",
            message:
                "An account with this email already exists.\n" + "Use a different email, or log in instead."
        };
    }

    // DUPLICATE USERNAME (from the database)
    // When saving to UsersTable fails (for example, because Username
    // must be unique), Supabase only says "Database error saving new user".
    if (message.includes("database error saving new user") || message.includes("username_unique")) {
        return {
            fieldId: "username",
            title: "Username not available",
            message:
                "This username is probably already taken.\n" + "Choose a different username and try again."
        };
    }

    // WEAK PASSWORD
    if (code === "weak_password") {
        return {
            fieldId: "password",
            title: "Weak password",
            message: "Choose a stronger password. Mix letters, numbers, and symbols."
        };
    }

    // INVALID EMAIL ADDRESS
    if (code === "email_address_invalid") {
        return {
            fieldId: "email",
            title: "Invalid email",
            message: "This email address can't be used. Try a different one."
        };
    }

    // NO INTERNET / TOO MANY ATTEMPTS / ANYTHING ELSE
    return (
        getCommonProblem(error) ?? {
            fieldId: null,
            title: "Account not created",
            message: error?.message || "Something went wrong. Try again."
        }
    );
}

// Keep the field order used by validateAccount when it looks for missing values.
function readAccountForm() {
    const birthday = getValue("birthday");
    return {
        firstName: getValue("firstName"),
        lastName: getValue("lastName"),
        age: profileAge(birthday),
        birthday,
        company: getValue("company"),
        position: getValue("position"),
        username: getValue("username"),
        email: getValue("email"),
        // Passwords are not trimmed (spaces can be part of a password)
        password: document.getElementById("password").value,
        confirmPassword: document.getElementById("confirmPassword").value
    };
}

// --- Connect everything to the create account form ---
function setupCreateAccount() {
    const form = document.getElementById("createAccountForm");
    const createAccountButton = document.getElementById("createAccountButton");

    if (!form || !createAccountButton) return;

    const birthday = document.getElementById("birthday");
    const age = document.getElementById("age");
    function updateAge() {
        age.value = profileAge(birthday.value);
    }
    birthday.max = getTodayDate();
    birthday.addEventListener("input", updateAge);
    birthday.addEventListener("change", updateAge);
    window.addEventListener("pageshow", updateAge);
    updateAge();

    setupPasswordToggle("password", "togglePassword");
    setupPasswordToggle("confirmPassword", "toggleConfirmPassword");

    form.addEventListener("submit", async function (event) {
        event.preventDefault();
        // Step 1. Read the account form.
        const account = readAccountForm();

        // Step 2. Check the form
        const formProblem = validateAccount(account);

        if (formProblem) {
            await showFormProblem(formProblem, "warning");
            return;
        }

        setButtonLoading(createAccountButton, true, "Creating account...");

        try {
            // Step 3. Check if the username is taken
            if (await isUsernameTaken(account.username)) {
                await showFormProblem({
                    fieldId: "username",
                    title: "Username already taken",
                    message: `"${account.username}" is already in use.\n` + "Choose a different username."
                });

                return;
            }

            // Step 4. Register the user in Supabase
            const { data, error } = await db.auth.signUp({
                email: account.email,
                password: account.password,
                options: {
                    data: {
                        firstName: account.firstName,
                        lastName: account.lastName,
                        age: Number(account.age),
                        birthday: account.birthday,
                        company: account.company,
                        position: account.position,
                        username: account.username
                    }
                }
            });

            if (error) throw error;

            // Step 5. Check for a "hidden" duplicate email
            // When "Confirm email" is ON, Supabase does NOT return an error
            // for an existing email. Instead, "identities" comes back empty.
            if (data.user && data.user.identities?.length === 0) {
                await showFormProblem({
                    fieldId: "email",
                    title: "Email already registered",
                    message:
                        "An account with this email already exists.\n" +
                        "Use a different email, or log in instead."
                });

                return;
            }

            // Step 6. Success
            if (data.session) {
                // Email confirmation is OFF: the user can log in right away.
                // Sign out so they log in on the login page themselves.
                await db.auth.signOut();

                await showMessage(
                    "success",
                    "Account created",
                    "Your iSave account is ready. You can now log in."
                );

                window.location.href = "../Login/Login.html";
            } else {
                // Email confirmation is ON: they must confirm first
                await showMessage(
                    "success",
                    "Check your email",
                    `We sent a confirmation link to ${account.email}.\n` +
                        "Confirm your account before logging in."
                );

                form.reset();
            }
        } catch (error) {
            logError("CREATE ACCOUNT", error);
            await showFormProblem(getSignUpProblem(error));
        } finally {
            // Always bring the button back, success or error
            setButtonLoading(createAccountButton, false);
        }
    });
}

// This page also registers a password click handler before setupCreateAccount runs.
const passwordInput = document.getElementById("password");
const togglePassword = document.getElementById("togglePassword");

togglePassword.addEventListener("click", function () {
    const isPassword = passwordInput.type === "password";

    passwordInput.type = isPassword ? "text" : "password";

    togglePassword.textContent = isPassword ? "HIDE" : "SHOW";
});

// Start after the page elements are ready.
document.addEventListener("DOMContentLoaded", setupCreateAccount);
