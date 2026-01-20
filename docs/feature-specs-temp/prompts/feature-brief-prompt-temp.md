Manual Sign Up for University Users (Continuation of the Recently Finished Frontend Implementation of the Manual Sign Up Flow for University Users)

# 1. Overview

Manual Sign Up for University Users enables legitimate university members to create their own Proficiency accounts even when the university has not imported or onboarded them yet. This flow is intended for students, faculty/teachers, and department heads, and it is explicitly not available to university admins or platform admins to avoid creating a privileged-account security gap.

The experience is a guided, four-step registration journey that starts with a university-issued Access Code, collects account details, sets a password, and completes email verification before the account becomes active.

# 2. Goals and Value

This feature reduces onboarding friction and operational bottlenecks caused by incomplete user imports, admin omissions, or delayed onboarding actions. It allows new hires, transferee students, and other missed users to access the system without waiting on university admin intervention.

It also preserves the platform’s tenant security posture by binding every self-created account to a specific university and role via the Access Code, while still allowing the user to supply their own identity details and a non-university email address when necessary.

# 3. Users and Segments

The intended users are university end-users: students, faculty/teachers, and department heads. Students require both a department and a program selection, while faculty/teachers and department heads require department but do not have programs as part of their profile for this flow.

University admins and platform admins are not allowed to use manual signup. Their accounts should only be created via the controlled admin and institutional onboarding paths already defined elsewhere in the system.

# 4. Scope and Non-Goals

In scope is making the currently integrated frontend flow fully functional end-to-end, including Access Code verification, account details capture, password policy enforcement, email verification via 6-digit code, and robust state retention while navigating backward within the flow. The feature also includes bot-abuse controls using an existing Turnstile-style challenge that can be reused from the university registration flow.

Out of scope for this iteration is a full university-admin interface for generating and managing Access Codes. For now, Access Codes will be pre-seeded per university in a way that is clearly identifiable as seeded, and structured to be a close behavioral match to the future admin-generated mechanism so it becomes a direct foundation rather than throwaway work.

# 5. Core Workflows

A user starts at the onboarding hub and selects “Create University Account.” They are taken to Step 1, where they enter an Access Code provided by their university and submit it for verification. If the code is valid, the system determines the university tenant and role associated with that code, and allows the user to proceed. If the code is invalid, expired, or otherwise not eligible, the user cannot continue.

In Step 2, the user completes account details. The role is shown as read-only (derived from the Access Code). The user selects a department from the university’s available departments, and if the role is student, they also select a program from the university’s available programs. The user then enters their university-issued ID, email address, and their first and last name. Before continuing to password setup, the flow introduces a lightweight confirmation step that asks the user to confirm that the provided information is correct, to reduce accidental mis-entry without introducing additional complex policy logic.

In Step 3, the user creates a password and confirms it. The system provides immediate feedback on whether the password meets requirements and prevents proceeding until it is valid. When Step 3 is successfully completed, the system triggers the email verification process and transitions to Step 4.

In Step 4, the user enters a 6-digit verification code sent to their email address. The user may request a resend subject to escalating cooldown rules, or choose to change their email address through a modal that captures the old email and the replacement email, then issues a new verification code. Once the code is verified, the account is activated and the user sees the “Account Created” success screen with an option to go to login and an automatic redirect shortly after.

# 6. Behavior and Rules

Access Code verification is mandatory and is the gate that binds the signup to a specific university tenant and a specific role. The role derived from the Access Code is not editable anywhere in the flow. Access Codes are initially pre-seeded, but they must still behave like “real” codes: they should have clear eligibility rules and be tracked in a way that will translate cleanly to later admin generation and governance, including the ability to distinguish seeded codes from admin-issued codes later.

Department and program are not embedded in the Access Code. Instead, the user selects from the university’s configured lists. The system must validate that the selected department and program belong to that university, and that program is only required when the role is student.

Step 2 requires university-issued ID, email, first name, and last name, plus department (and program for students). Email does not need to be university-issued; any valid email format is acceptable. Uniqueness and conflict handling must be enforced according to existing system rules (for example, preventing duplicate accounts for the same university-issued ID within the same university tenant).

Passwords must be 8 to 25 characters and include at least one letter, at least one number, and at least one symbol or special character. The confirm password must match exactly. The UI should reflect these rules consistently, including updating any existing helper text that currently suggests different requirements.

Email verification uses a 6-digit code and the code expires after 5 minutes. Resend behavior is throttled as follows: the first resend is available after 30 seconds, then 1 minute, then 1 minute 30 seconds, then 2 minutes, and on the fifth resend attempt the system blocks further resends and requires a 5-minute wait. The UI must display a real-time countdown until the next allowed resend. Email changes are allowed up to three consecutive times per signup session; after that, further changes are blocked with an escalating cooldown behavior consistent with the resend concept, and bot protection is applied to reduce abuse.

# 7. Edge Cases and Constraints

Users must be able to navigate backward within the signup steps without losing what they entered during the current signup attempt. However, a full page refresh should reset the flow and remove progress; the user should be warned that refreshing will discard their in-progress registration. Temporary persistence becomes “durable” only once the user reaches the email verification step, so that verification and resend logic can function reliably, but this temporary state should still be treated as cancellable and not equivalent to an active account.

The flow must handle common conflicts cleanly, including cases where an email address or university-issued ID is already associated with an existing account. It must also prevent brute-force or spam behavior on verification and resend actions through the defined throttles and bot protection.

# 8. Acceptance Scenarios

Given a user with a valid Access Code, when they verify the code, complete account details with valid department/program selections, confirm their details, set a compliant password, and enter the correct 6-digit email code within 5 minutes, then the system activates the account under the correct university tenant and role and shows the “Account Created” screen followed by redirect to login.

Given a user who enters an invalid or expired Access Code, when they attempt to verify it, then the system blocks progression to Step 2 and provides a clear error state without exposing internal university or role details.

Given a user on the email verification step, when they request resends repeatedly, then the system enforces the escalating cooldown schedule with a real-time countdown, and on the fifth resend attempt locks resends for 5 minutes.

Given a user on the email verification step, when they attempt to change their email more than three consecutive times in the same signup session, then the system blocks further changes and requires a longer wait consistent with the throttling concept, while ensuring a new verification code is sent only when allowed.

# 9. Assumptions

Universities (tenants), departments, programs, and the relevant user roles already exist in the system and can be referenced by the signup flow. Email delivery capability exists for sending verification codes. The existing bot-protection mechanism used in university registration can be reused for signup verification-related actions.

Existing database tables likely support the required user and tenant associations; implementation should confirm current schema before introducing new structures, using `docs/database-schema.md` as a reference baseline rather than an immutable source of truth.

# 10. Success Criteria

Success is measured by legitimate users being able to self-register without admin intervention in a single session, with minimal drop-off caused by lost state, unclear validation, or email verification friction. Operationally, it should reduce support cases related to missing imports and reduce the manual workload for university admins.

Security success means no pathway exists for university admins or platform admins to self-create accounts via this flow, no cross-tenant account creation occurs, and abuse controls effectively prevent spam verification requests or brute-force code entry.

# 11. Glossary

Access Code is a university-issued code used to verify eligibility and bind a signup to a specific university tenant and role. Tenant is a university’s isolated space in the system, ensuring users and data belong to the correct university. Turnstile refers to a bot-protection challenge used to limit automated abuse during sensitive actions like verification, resend, or change-email. Pending registration is the temporary saved state of a signup that has reached email verification but is not yet an active account.
