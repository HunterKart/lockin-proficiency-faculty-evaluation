# UI QA Guide — Manual University Signup (007)

Date: 2026-01-18  
Audience: QA testers, developers, product reviewers  
Scope: UI-only testing (as if you are a normal user)

This guide helps you manually verify the **Manual University Signup** flow end-to-end, including recovery and abuse-protection behaviors. It assumes Access Codes are **seeded** (there is no “create codes” admin feature yet).

---

## 1) What you are testing (plain-language)

You are validating that:

1) A user can create a university account through the 4-step flow:
   - Step 1: Access Code
   - Step 2: Account Details
   - Step 3: Set Password
   - Step 4: Email Verification (6-digit code)
2) If something goes wrong (refresh, lost session, wrong code, forgot password), the user sees clear guidance and can recover safely.
3) The system blocks repeated abuse (too many resends, too many wrong codes, too many email changes).

---

## 2) Important note: Access Codes are seeded (for now)

Today, Access Codes are created by database migrations (seed data). That means:

- You do not create Access Codes in the UI yet.
- You use the seeded codes to test the flow.

Common seeded examples (may vary by environment):

- Student: `UCLM-STU-0001`
- Faculty: `UCLM-FAC-0001`
- Department Head: `UCLM-DH-0001`

If these don’t work, ask a developer to confirm which codes exist in the current environment.

---

## 3) QA prerequisites (UI-only)

### A) You need a working email inbox for OTP

Step 4 uses a 6-digit email code. To complete the flow, you must be able to read the email.

Typical setups:

- Local email inbox like Mailpit/Mailhog (recommended for dev)
- A real email address if SMTP is configured

### B) Choose test data that won’t conflict

To avoid collisions, pick:

- A new email address (never used before in this environment)
- A new University ID (school ID) for the same university
- A new username

Suggestion: use a consistent pattern like:

- Email: `qa.manual.signup+<timestamp>@gmail.com`
- Username: `uclm-qa-<timestamp>`
- University ID: `99<random 6 digits>`

---

## 4) Test matrix (recommended order)

Start with Student (it covers the most fields), then do Faculty/Department Head.

- [ ] Student happy path (includes Program selection)
- [ ] Faculty happy path (Program should not be required)
- [ ] Department Head happy path (Program should not be required)
- [ ] Recovery + safeguards tests (Step 4)

---

## 5) Happy path — Student flow (Step 1 → Step 4)

### Step 1 — Verify Access Code

1) Go to “Create University Account” / University signup
2) Enter Access Code: `UCLM-STU-0001`
3) Click “Verify Code”

Expected:

- You move to Step 2 (Account Details)
- You see a role label that matches Student

### Step 2 — Account Details

1) Select a Department
2) Select a Program (required for Student)
3) Fill in:
   - University ID
   - Email
   - First Name
   - Last Name
   - Username
4) Click “Continue”

Expected:

- You move to Step 3 (Set Password)
- No page refresh happens; it should feel fast and stable

### Step 3 — Set Password

1) Enter a password that meets the rules:
   - 8–25 characters
   - includes at least: a letter, a number, and a symbol
2) Confirm the password
3) Click “Create Account”

Expected:

- You move to Step 4 (Email Verification)
- You receive a 6-digit email code

### Step 4 — Email Verification

1) Get the 6-digit code from your email inbox
2) Enter the code
3) Click “Verify Code”

Expected:

- You land on “Account Created” / success screen
- The account is activated

---

## 6) Happy path — Faculty / Department Head differences

Repeat the same steps using:

- Faculty code: `UCLM-FAC-0001`
- Department Head code: `UCLM-DH-0001`

Expected differences:

- Program selection should not be required.
- Program dropdown should be disabled or show “Not required” behavior.

---

## 7) Step 1 negative tests (Access Code screen)

### A) Empty code

- [ ] Leave Access Code blank, try to submit

Expected:

- Button should remain disabled or show a helpful error
- You should not proceed

### B) Invalid code

- [ ] Enter a made-up code like `INVALID-CODE-123`

Expected:

- You stay on Step 1
- You see a neutral message like “Invalid or expired access code.”
- It should not reveal university details or role details

### C) “Exhausted” code (single-use behavior)

This is UI-only, but it requires you to reuse the same code after it was used once.

1) Successfully complete signup using a single-use code (example: `UCLM-STU-0001`)
2) Try Step 1 again using the same Access Code

Expected:

- The system blocks it as invalid/expired/unavailable
- You should not be able to start another signup with the same code

---

## 8) Step 2 negative tests (Account Details)

### A) Missing required fields

- [ ] Try to continue with missing fields (e.g., empty email or empty University ID)

Expected:

- “Continue” is disabled OR you see a clear message
- You do not proceed to Step 3

### B) Username rules

- [ ] Try an invalid username (uppercase letters, spaces, special characters, too short)

Expected:

- You see a clear instruction about allowed username format
- You cannot proceed until fixed

### C) Conflict behavior (safe messages)

You can test conflicts by reusing already-taken values.

Try each (one at a time):

- [ ] Use an email that already exists
- [ ] Use a username that already exists for the same university
- [ ] Use a University ID (school ID) that already exists for the same university

Expected:

- You get a “can’t use these details” style message (safe wording)
- It should not confirm sensitive account details beyond what a normal user needs

---

## 9) Step 3 negative tests (Set Password)

### A) Password mismatch

- [ ] Enter two different passwords

Expected:

- You see a mismatch message
- You cannot proceed

### B) Policy checks

Try each and confirm the UI blocks or the server rejects:

- [ ] Too short (< 8)
- [ ] Too long (> 25)
- [ ] No number
- [ ] No symbol

Expected:

- Clear message about the requirement
- You cannot proceed until compliant

---

## 10) Step 4 durability and recovery tests (Email Verification)

### A) Refresh behavior (should still work)

1) Reach Step 4
2) Refresh the browser page

Expected:

- Step 4 still loads and shows your email being verified
- You can still enter the OTP

### B) “Resume Verification” after losing session cookie

Goal: simulate a user who lost their Step 4 session.

1) Reach Step 4
2) Open your browser’s storage/cookie settings
3) Delete the `manual_signup_token` cookie for the app/backend
4) Refresh Step 4

Expected:

- You see a “Resume Verification” form

Then:

5) Enter your email/username + password you set in Step 3
6) Click “Resume Verification”

Expected:

- Step 4 becomes usable again (OTP input enabled)
- If the previous OTP expired, the system may send a new OTP (unless blocked by resend limits)

### C) “Forgot password?” (pending signup, before activation)

Goal: reset the password without activating the account.

1) Reach Step 4 (do not verify OTP)
2) Click “Forgot password?”
3) Enter email/username and submit

Expected:

- You see a neutral “instructions will be sent” confirmation
- You receive a reset link email

4) Open the reset link and set a new password

Expected:

- You return to Email Verification step to finish verification
- The account should still not be activated until OTP is verified

---

## 11) Step 4 safeguards tests (resend, wrong codes, change email)

These tests confirm the system slows down repeated abuse and gives clear “wait” guidance.

### A) Resend countdown and lock

1) On Step 4, click “Resend Code”

Expected:

- Resend becomes disabled until the countdown finishes
- You see a message like “Resend available in …”

2) Repeat resends until the system locks resends for a longer wait period

Expected:

- You see a lock message like “Resend locked. Try again in …”
- You cannot resend until the lock expires

### B) Wrong OTP lockout

1) Enter an incorrect OTP several times

Expected:

- Early attempts: “Invalid or expired verification code.”
- After repeated wrong entries: verification becomes locked temporarily
- You see a clear “Try again in …” countdown/message
- Attempts during the lock should not keep making the lock worse immediately

### C) Change email limits

1) Use “Change Email” to enter a new email

Expected:

- Email updates on the screen
- A new OTP is sent to the new email address
- You see remaining attempts or lock messaging (if displayed)

2) Repeat email changes until it becomes temporarily locked

Expected:

- You are blocked with a clear message and wait time

---

## 12) Back navigation retention (Steps 1–3) and refresh warning

### A) Back navigation should keep your inputs

1) Reach Step 3 and type a password
2) Click “Back” to Step 2

Expected:

- Step 2 fields still contain what you typed earlier

3) Click “Continue” back to Step 3

Expected:

- Password fields still contain your typed values

### B) Refresh warning for Steps 1–3

1) On Step 2 or Step 3, refresh the browser page

Expected:

- You see a warning that the previous steps are missing
- Inputs are disabled
- You are instructed to return to Step 1

---

## 13) Usability and UI polish checks (quick)

These are “feel” checks that catch common UX regressions.

- [ ] Buttons that can be clicked show a pointer cursor; disabled buttons clearly look disabled.
- [ ] Error messages are readable, not overly technical, and appear near the relevant form area.
- [ ] The page does not “blink” or jump while typing in fields.
- [ ] On a small screen (mobile width), the layout still fits and is usable without horizontal scrolling.

---

## 14) What to record when reporting a bug

When something fails, record:

- Which step you were on (1–4)
- Which role (Student/Faculty/Department Head)
- The exact button you clicked
- The exact message shown on screen
- Whether you refreshed or navigated back
- The test email you used (so devs can locate OTP/reset emails)

---

## 15) Reference docs

- `specs/007-manual-university-signup/quickstart.md` (dev run instructions)
- `specs/007-manual-university-signup/access-code-seeding.md` (how seeded access codes work)

