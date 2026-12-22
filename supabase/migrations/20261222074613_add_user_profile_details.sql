-- User Profile | Existing rows stay untouched until the owner saves.
-- Registration still creates the base row. Passwords stay in Supabase Auth.
set local lock_timeout = '2s';

alter table public."UsersTable"
    add column "MiddleName" text,
    add column "Nickname" text,
    add column "UseFirstName" boolean,
    add column "NatureOfCompany" text,
    add column "NatureOfWork" text,
    add column "SalaryGrade" text;
