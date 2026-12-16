// iSave | Login

// =====================================================
// 5. LOGIN PAGE
// =====================================================

// -----------------------------------------------------
// 5A. Turn a login error into a clear message
// -----------------------------------------------------

function getLoginProblem(error) {

    const code = error?.code ?? "";
    const message = (error?.message ?? "").toLowerCase();

    // WRONG EMAIL OR PASSWORD
    // (Supabase never says which one is wrong, on purpose,
    //  so nobody can find out which emails have accounts.)
    if (code === "invalid_credentials" || message.includes("invalid login credentials")) {

        return {
            fieldId: "password",
            title: "Incorrect email or password",
            message:
                "The email or password you entered doesn't match any account.\n" +
                "Check both fields, then try again."
        };

    }

    // EMAIL NOT CONFIRMED YET
    if (code === "email_not_confirmed" || message.includes("email not confirmed")) {

        return {
            fieldId: "email",
            title: "Email not confirmed",
            message:
                "Open the confirmation link we sent to your email,\n" +
                "then log in again."
        };

    }

    // NO INTERNET / TOO MANY ATTEMPTS / ANYTHING ELSE
    return getCommonProblem(error) ?? {
        fieldId: null,
        title: "Login failed",
        message: error?.message || "Something went wrong. Try again."
    };

}

// -----------------------------------------------------
// 5B. Connect everything to the login form
// -----------------------------------------------------

function setupLogin() {

    const loginForm = document.getElementById("loginForm");
    const loginButton = document.getElementById("loginButton");
    const loginMessage = document.getElementById("loginMessage");

    // Not on the login page
    if (!loginForm || !loginButton) return;

    setupPasswordToggle("password", "togglePassword");

    loginForm.addEventListener("submit", async function (event) {

        event.preventDefault();

        // STEP 1: Read email and password
        const email = getValue("email");
        const password = document.getElementById("password").value;

        // STEP 2: Make sure both are filled in
        if (!email || !password) {

            await showFormProblem({
                fieldId: !email ? "email" : "password",
                title: "Missing information",
                message: "Enter your email and password to log in."
            }, "warning");

            return;

        }

        if (loginMessage) loginMessage.textContent = "";
        setButtonLoading(loginButton, true, "Logging in...");

        try {

            // STEP 3: Log in with Supabase
            const { error } = await db.auth.signInWithPassword({
                email: email,
                password: password
            });

            if (error) throw error;

            // STEP 4: Success, go to the dashboard
            if (loginMessage) loginMessage.textContent = "Login successful. Redirecting...";
            window.location.href = "../Dashboard/Dashboard.html";

        } catch (error) {

            logError("LOGIN", error);

            // Bring the button back first, then show the warning
            // (not needed on success, because the page changes)
            setButtonLoading(loginButton, false);

            await showFormProblem(getLoginProblem(error), "warning");

        }

    });

}

// Create Account button
document.querySelector(".signin-button").onclick = function () {
    window.location.href='../CreateAccount/CreateAccount.html';
};

// Start Login
document.addEventListener("DOMContentLoaded", function () {
    setupLogin();
});
