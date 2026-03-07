# Manual User Sign Up via Access Code (Frontend)

## Goal
Implement a **frontend-only** manual user registration flow where a user:
- Enters a university-issued **access code**
- Completes account details
- Sets a password
- Verifies email via **6-digit OTP**
- Sees a success screen and goes to **Log in**

## Scope
- **Included**
  - UI/UX flow design and implementation
  - Routes and screen sequencing
  - Reusable UI components (step header, OTP input)
  - Loading/disabled/error UI states
  - Mobile responsive layout
- **Excluded**
  - Creating/modifying backend endpoints
  - Access-code validation logic (beyond calling existing APIs)
  - Email delivery logic
  - Auth/session logic changes

## Current Entry Point (Already Exists)
- **Route:** `/signup`
- **File:** `apps/frontend/src/routes/public/signup.tsx`
- This is the onboarding hub screen ("Welcome to the Proficiency onboarding hub") with CTAs.

## Additional Entry Point (Login)
- **Route:** `/login`
- **File:** `apps/frontend/src/routes/public/login.tsx`
- The "Sign up" CTA now redirects directly to **Step 1**:
  - `/signup/university/verify-invitation`

## Route Map (TanStack Router)
Add a dedicated route per step for refresh/back safety:

- **Step 1:** `/signup/university/verify-invitation`
- **Step 2:** `/signup/university/account-details`
- **Step 3:** `/signup/university/set-password`
- **Step 4:** `/signup/university/email-verification`
- **Success:** `/signup/university/success`

Update:
- `apps/frontend/src/routes/paths.ts`
- `apps/frontend/src/routes/router.tsx`

Removed:
- `/signup/university` (route + page removed)

## Shared Layout
Create a shared shell to match the provided designs:

- **Component:** `UniversitySignupShell`
- **Responsibility**
  - Uses `AuthShell` to keep auth layout (corner logo, no public nav)
  - Renders centered card with:
    - Back link row (e.g., “Back to Set Password”)
    - Step label (e.g., `STEP 4 OF 4`)
    - Title + helper text
    - Child content (form)

Implemented:
- `apps/frontend/src/components/layout/UniversitySignupShell.tsx`

## Screen Specs

### Step 1 — Verify Invitation (Access Code)
- **Header:** Verify Invitation
- **Input:** Access Code
- **Primary CTA:** Verify Code
- **Helper text:** “This code was provided by the EDP Section.” (or final approved copy)
- **Behavior**
  - Disable CTA until code is non-empty
  - On submit: proceeds to Step 2 (UI-only)

Implemented:
- `apps/frontend/src/routes/public/signup/verify-invitation.tsx`

### Step 2 — Account Details
- **Header:** Account Details
- **Fields** (per design; some may be prefilled/disabled from invite payload)
  - Role, Department, Program (likely read-only)
  - University/School ID
  - Email
  - First Name, Last Name
- **Primary CTA:** Continue
- **Behavior**
  - Disable CTA until required fields are valid
  - On submit: proceeds to Step 3 (UI-only)

Implemented:
- `apps/frontend/src/routes/public/signup/account-details.tsx`

### Step 3 — Set Password
- **Header:** Set Password
- **Fields**
  - Password
  - Confirm Password
- **Password hint:** “At least 8 characters, 1 capital letter, 1 number”
- **Primary CTA:** Create Account
- **Behavior**
  - Validate confirm matches
  - On submit: proceeds to Step 4 (UI-only)

Implemented:
- `apps/frontend/src/routes/public/signup/set-password.tsx`

### Step 4 — Email Verification (OTP)
- **Step label:** `STEP 4 OF 4`
- **Title:** Email Verification
- **Helper text**
  - “Enter the 6-digit code sent to your email.”
  - “Code expires in X minutes; you can request a new one if it expires.”
- **OTP input:** 6 single-character boxes
- **Primary CTA:** Verify (or “Verify Code”, depending on final UX copy)
- **Secondary:** Resend Code
- **Optional:** Change Email
- **Behavior**
  - Enable Verify only when all 6 digits are present
  - OTP supports:
    - auto-advance
    - backspace to previous
    - paste full 6-digit code
  - Resend shows confirmation:
    - “New code sent; the previous code is no longer valid.”
  - Change Email returns user to the email entry step (typically Step 2)

UI notes implemented:
- OTP boxes show a subtle `0` placeholder when empty.
- Resend Code underlines on hover.
- Change Email becomes a full-width muted/gray pill on hover while remaining a plain row at rest.

Implemented:
- `apps/frontend/src/routes/public/signup/email-verification.tsx`
- `apps/frontend/src/components/verification/OtpInput.tsx`

### Success — Account Created
- **UI**
  - Blue checkmark icon
  - Title: “Account Created!”
  - Message: “Your account setup is complete. You may now access Proficiency.”
  - CTA: “Go to Login”
- **Behavior**
  - CTA navigates to `/login`
  - Optional: auto-redirect countdown (button stays interactive)

Implemented:
- `apps/frontend/src/routes/public/signup/success.tsx`

## State Handling Between Steps
Persist minimal state so refresh/back works:

Current status:
- Not implemented yet (UI-only flow uses local state per page).

## Reusable Components
- `OtpInput`
  - Props: `length=6`, `value`, `onChange`, optional `disabled`
  - Supports paste + keyboard nav

## UI/UX Standards
- Use shadcn/ui components where possible (`Button`, `Input`, `Form`, etc.)
- Mobile-first layout, centered card
- Clear disabled/loading/error states
- Accessibility:
  - Correct labels and `aria` attributes
  - Focus management (first invalid field, OTP auto-focus)

## Task Checklist

### Routing
- [x] Add new `publicPaths` entries for the manual signup steps
- [x] Register routes in `apps/frontend/src/routes/router.tsx`

### Layout
- [x] Implement `UniversitySignupShell` to match the provided designs

### Components
- [x] Implement `OtpInput` (6 boxes, paste/backspace/auto-advance)

### Screens
- [x] Step 1 Verify Invitation
- [x] Step 2 Account Details
- [x] Step 3 Set Password
- [x] Step 4 Email Verification
- [x] Success screen

### UX Polish
- [x] Disabled states (CTA gating)

### Optional Tests
- [ ] OTP input behaviors (paste/backspace)
- [ ] Route navigation between steps
- [ ] Verify button enable/disable logic
