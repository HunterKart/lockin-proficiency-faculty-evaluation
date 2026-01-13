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
- **File:** `frontend/src/routes/public/signup.tsx`
- This is the onboarding hub screen ("Welcome to the Proficiency onboarding hub") with CTAs.

## Proposed Route Map (TanStack Router)
Add a dedicated route per step for refresh/back safety:

- **Step 1:** `/signup/university/verify-invitation`
- **Step 2:** `/signup/university/account-details`
- **Step 3:** `/signup/university/set-password`
- **Step 4:** `/signup/university/email-verification`
- **Success:** `/signup/university/success`

Update:
- `frontend/src/routes/paths.ts`
- `frontend/src/routes/router.tsx`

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

## Screen Specs

### Step 1 — Verify Invitation (Access Code)
- **Header:** Verify Invitation
- **Input:** Access Code
- **Primary CTA:** Verify Code
- **Helper text:** “This code was provided by the EDP Section.” (or final approved copy)
- **Behavior**
  - Disable CTA until code is non-empty
  - On submit: call existing backend endpoint; on success proceed to Step 2
  - Inline error placeholder on failure

### Step 2 — Account Details
- **Header:** Account Details
- **Fields** (per design; some may be prefilled/disabled from invite payload)
  - Role, Department, Program (likely read-only)
  - University ID
  - Email
  - First Name, Last Name
- **Primary CTA:** Continue
- **Behavior**
  - Disable CTA until required fields are valid
  - On submit: persist details and proceed to Step 3

### Step 3 — Set Password
- **Header:** Set Password
- **Fields**
  - Password
  - Confirm Password
- **Password hint:** “At least 8 characters, 1 capital letter, 1 number”
- **Primary CTA:** Create Account
- **Behavior**
  - Validate confirm matches
  - On submit: call existing backend endpoint; on success proceed to Step 4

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

### Success — Account Created
- **UI**
  - Blue checkmark icon
  - Title: “Account Created!”
  - Message: “Your account setup is complete. You may now access Proficiency.”
  - CTA: “Go to Login”
- **Behavior**
  - CTA navigates to `/login`
  - Optional: auto-redirect countdown (button stays interactive)

## State Handling Between Steps
Persist minimal state so refresh/back works:
- Recommended: `sessionStorage` for flow payload (access code, email, user details, step progress)
- Alternative: small route-scoped React context provider

## Reusable Components
- `SignupStepHeader`
  - Props: `stepLabel`, `title`, `description`
- `BackLinkRow`
  - Props: `label`, `onClick`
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
- [ ] Add new `publicPaths` entries for the manual signup steps
- [ ] Register routes in `frontend/src/routes/router.tsx`

### Layout
- [ ] Implement `UniversitySignupShell` to match the provided designs

### Components
- [ ] Implement `OtpInput` (6 boxes, paste/backspace/auto-advance)
- [ ] Implement shared header/back link components

### Screens
- [ ] Step 1 Verify Invitation
- [ ] Step 2 Account Details
- [ ] Step 3 Set Password
- [ ] Step 4 Email Verification
- [ ] Success screen

### UX Polish
- [ ] Loading states
- [ ] Disabled states
- [ ] Inline error placeholders
- [ ] Responsive checks (mobile/tablet/desktop)

### Optional Tests
- [ ] OTP input behaviors (paste/backspace)
- [ ] Route navigation between steps
- [ ] Verify button enable/disable logic
