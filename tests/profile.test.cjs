// Run with node --test tests/profile.test.cjs. No network or database is used.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const app = vm.createContext({
    window: { supabase: { createClient: () => ({}) } },
    document: { addEventListener() {} }
});

for (const file of ["UniversalJS.js", "UserProfile.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), app, { filename: file });
}

const user = { id: "owner", email: "test@example.com" };
const row = {
    FirstName: "Mika", LastName: "Reyes", Username: "mika.reyes", Birthday: "1998-03-14",
    Company: "Example", Position: "Developer", Email: user.email, MiddleName: null, SalaryGrade: null,
    Nickname: "Miks", UseFirstName: false, NatureOfCompany: "Information Technology",
    NatureOfWork: "Software Development"
};

test("age changes on the birthday and ignores future and impossible dates", () => {
    assert.equal(app.profileAge("1998-03-14", "2026-03-13"), 27);
    assert.equal(app.profileAge("1998-03-14", "2026-03-14"), 28);
    assert.equal(app.profileAge("2000-02-29", "2025-03-01"), 25);
    assert.equal(app.profileAge("2025-02-29", "2026-03-14"), "");
    assert.equal(app.profileAge("2026-03-15", "2026-03-14"), "");
    assert.equal(app.profileAge("", "2026-03-14"), "");
});

test("legacy rows need completion and reading them never fills in missing values", () => {
    const old = Object.freeze({ ...row, Nickname: null, UseFirstName: null, NatureOfWork: null });
    const details = app.profileDetails(old, user);
    assert.equal(details.nickname, "");
    assert.equal(app.profileComplete(details), false);
    assert.equal(app.profileComplete(app.profileDetails(row, user)), true);
    assert.equal(app.profileDetails({ ...row, UseFirstName: true }, user).nickname, "Mika");
});

test("profile reads and writes exclude passwords, account identifiers and unrelated columns", () => {
    const details = app.profileDetails(row, user);
    assert.doesNotMatch(vm.runInContext("profileSelect", app), /Password|UserID|\*/);
    assert.deepEqual({ ...app.profileChanges(row, details) }, {});
    const edits = { ...details, nickname: "M", password: "unused", UserID: "other", email: "unverified@example.com" };
    assert.deepEqual({ ...app.profileChanges(row, edits) }, { Nickname: "M" });
    const legacy = { ...row, Company: " Example ", MiddleName: "" };
    assert.deepEqual({ ...app.profileChanges(legacy, edits) }, { Nickname: "M" });
    const birthday = "1997-12-20";
    assert.deepEqual({ ...app.profileChanges(row, { ...details, birthday }) },
        { Birthday: birthday, Age: app.profileAge(birthday) });
});

test("user verification rejects a session switched to a different account", async () => {
    const mock = vm.runInContext("db", app);
    mock.auth = { getUser: async () => ({ data: { user } }) };
    assert.equal(await app.getProfileOwner("owner"), user);
    await assert.rejects(app.getProfileOwner("other"), /session changed/);
});

test("registration recalculates age from the birthday even if the locked value is tampered with", () => {
    const elements = { birthday: { value: "1998-03-14" }, age: { value: "111" } };
    app.document.getElementById = id => elements[id] || { value: "", addEventListener() {} };
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "CreateAccount", "CreateAccountJS.js"), "utf8"), app);
    app.getTodayDate = () => "2026-03-13";
    assert.equal(app.readAccountForm().age, 27);
    elements.birthday.value = "2026-03-14";
    assert.equal(app.readAccountForm().age, "");
});
