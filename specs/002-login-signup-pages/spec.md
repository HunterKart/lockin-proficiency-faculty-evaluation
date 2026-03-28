# Feature Specification: Login & Sign‑Up Pages (Routing + Placeholder UX)

**Feature Branch**: `002-login-signup-pages`  
**Created**: 2025-10-23  
**Status**: Draft  
**Input**: User description:

> # Login & Sign‑Up Pages — What & Why (Routing + Placeholder UX)
>
> This scope follows the completed public landing page and introduces dedicated login and sign‑up experiences. The immediate goal is to establish clear routes, page structures, and copy/UX that set expectations. No true authentication, authorization, data persistence, or integrations are included yet; those will follow in the next milestone. The desired outcome is that visitors can navigate from the landing page to non‑functional but realistic login and registration screens that convey how the system will work and where they belong.
>
> The landing page remains the single entry point. Both the navbar and hero contain “Log in” and “Sign up” calls‑to‑action. Clicking “Sign up” routes to the sign‑up page; clicking “Log in” routes to the login page. The two CTAs behave consistently wherever they appear on the landing page.
>
> Upon arriving at the sign‑up page, the user sees a simple, clean layout centered in the viewport. A primary card appears in the center; the system logo is visually present to the right of the card content. The card contains concise copy that explains that Proficiency supports university‑level adoption and individual user onboarding. Two primary actions are presented in order: first, “Register a University” for institutions wishing to join Proficiency to leverage its faculty‑evaluation capabilities (helper line: “Bring Proficiency to your institution.”); second, “Sign up with Your University” for individuals whose university already uses Proficiency or who were missed during bulk import (helper line: “Your university already uses Proficiency? Create your account here.”). Beneath the second action, a short text link—“Already have an account?”—routes to the login page.
>
> Choosing “Register a University” sends the visitor to a dedicated university‑registration page. For this phase it is a placeholder that confirms the intent (onboarding an institution) without collecting real data. A brief paragraph clarifies that full registration will be available in the next release and points users to the contact page for questions.
>
> Choosing “Register into your University” starts a two‑step placeholder flow. Step one shows a moderate‑sized card asking the user to select their university from an available list. The interaction is purely illustrative (e.g., a non‑functional dropdown or search field) and includes a small but noticeable link: “Your university isn’t here?” Following that link explains that the university may not be registered yet. If the user wishes to proceed, they are sent to the contact route to submit an inquiry, and returning from contact brings them back to the selection step. After a selection is made, step two displays the future registration form’s shell—labels, fields, and a primary button that does not submit. This reinforces the flow while avoiding any real account creation.
>
> Visitors who arrive via “Log in” on the landing page or via “Already have an account?” on the sign‑up page land on the login page. The page presents a non‑functional form with fields for “Email or Username” and “Password,” a checkbox labeled “Remember me”, and a “Forgot Password?” link that routes to a dedicated placeholder page with a non‑functional recovery form. Outside the main form, a short sentence—“Need an account? Sign up”—provides a link back to sign‑up. Clicking that link first opens a non‑blocking modal (dismissible via Escape or clicking outside) reminding users that accounts are created only if their university participates in the system; closing the modal routes them to step one of the “Register into your University” flow.
>
> Cross‑page behavior aims to reduce confusion and support exploration. Header and footer elements remain consistent with the landing page. Back/close affordances on the sign‑up and login pages return users to the previous context without committing them. In a future iteration—once real registration is enabled—successful registration will redirect to the login page with a short confirmation message; for now, any primary button shows a benign “Coming soon” state and keeps the user on the current screen. All pages are responsive and accessible, with clear focus states and keyboard navigability.
>
> Out of scope for this phase are: validating inputs, persisting data, creating or authenticating accounts, sending emails, handling session state, enforcing authorization, and implementing the full password‑reset flow. Those will be addressed in the subsequent authentication/authorization milestone, for which these routes and UX shells will serve as the foundation.
>
> Copy and labels are finalized for this phase. The two sign‑up actions read “Register a University” and “Sign up with Your University.” The first is for institutions wishing to adopt Proficiency; the second is for individuals at affiliated universities or anyone missed in a bulk import. Short helper lines beneath each button clarify intent: under the first, “Bring Proficiency to your institution.” Under the second, “Your university already uses Proficiency? Create your account here.”
>
> The login form label explicitly reads “Email or Username” alongside “Password,” reflecting that either identifier will be accepted once functionality is enabled later. The checkbox label is “Remember me,” anticipating a future persistent‑login experience while remaining non‑functional in this milestone.
>
> The “Forgot Password?” link leads to a dedicated placeholder page that already presents a non‑functional recovery form with a single “Email or Username” field and a submit button. Submitting shows a benign “Check your inbox soon” message without performing any action, and a “Back to Log in” link returns to the login page.
>
> The “Your university isn’t here?” link on step one of user registration opens a brief explanation page, not a modal, to keep things readable and accessible. The message is concise: the university may not be registered yet, may still be under setup or review, or the system could be experiencing an issue if the university should appear but doesn’t. From there, users can continue to “Contact us” to submit a ticket, “Return to Sign up,” or “Go to Home,” with “Return to Sign up” as the default emphasis.
>
> Every page in this flow includes minimal, consistent navigation to reduce friction: a visible “Back” control that returns to the previous step without a full reload, a link to the landing page from headers/footers, and clear close/dismiss affordances for any dialogs. This preserves momentum for users exploring the non‑functional prototypes while avoiding dead ends.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Navigate from Landing to Login/Sign‑Up (Priority: P1)

Visitors can discover and use consistent “Log in” and “Sign up” calls‑to‑action on the landing page (navbar and hero) to reach the respective pages.

**Why this priority**: Establishes clear entry points for prospective users; without this, the rest of the flow is unreachable.

**Independent Test**: From the landing page, verify visibility and consistent behavior of both CTAs in all placements and that they route to the correct pages.

**Acceptance Scenarios**:

1. Given the landing page is visible, When a user clicks “Sign up” in the hero, Then the Sign‑Up page loads.
2. Given the landing page is visible, When a user clicks “Log in” in the navbar, Then the Login page loads.
3. Given the landing page is visible, When a user clicks either CTA wherever it appears, Then the destination is consistent (Sign‑Up for “Sign up”, Login for “Log in”).

---

### User Story 2 - Sign‑Up Page with Two Primary Actions (Priority: P2)

Visitors arriving at Sign‑Up see a centered card with copy explaining institutional vs. individual onboarding, two primary actions in order, and a link to Login.

**Why this priority**: Sets expectations and guides users to the right path, reducing confusion.

**Independent Test**: Load the Sign‑Up page directly and confirm layout, copy, button order, helper lines, and presence of “Already have an account?” link.

**Acceptance Scenarios**:

1. Given the Sign‑Up page, When viewing the main card, Then “Register a University” appears first with helper “Bring Proficiency to your institution.”
2. Given the Sign‑Up page, When viewing the actions, Then “Sign up with Your University” appears second with helper “Your university already uses Proficiency? Create your account here.”
3. Given the Sign‑Up page, When clicking “Already have an account?”, Then the Login page loads.
4. Given a desktop viewport (≥1024px), When loading Sign‑Up, Then the layout approximates the approved sign-up mockup used during planning: primary content column on the left (heading, copy, two actions, helper text) and a visual/logo area on the right; on small screens, these stack with the content first.
5. Given the Sign‑Up page, When inspecting visual emphasis, Then the first action is styled as the primary call to action and the second as a secondary action, with clear focus states; helper text appears under actions consistent with the mockup.

---

### User Story 3 - “Register a University” Placeholder (Priority: P3)

Institutions choosing to register land on a simple page confirming intent and explaining full registration will be available next release, with a pointer to Contact.

**Why this priority**: Enables institutions to self‑identify and learn next steps without collecting data yet.

**Independent Test**: Click “Register a University” from Sign‑Up and verify copy and link to Contact.

**Acceptance Scenarios**:

1. Given Sign‑Up, When clicking “Register a University”, Then a dedicated university‑registration placeholder page loads.
2. Given the placeholder page, When scanning explanatory text, Then it mentions availability in the next release and includes a link to Contact.

---

### User Story 4 - “Sign up with Your University” Two‑Step Placeholder (Priority: P2)

Individuals select their university (illustrative control) in Step 1, with a “Your university isn’t here?” link to an explanation page; after selection, Step 2 shows the non‑functional registration form shell.

**Why this priority**: Demonstrates the future onboarding flow while avoiding real account creation.

**Independent Test**: Start at Sign‑Up, choose “Sign up with Your University”, confirm Step 1 selection UI and link, navigate to explanation, return to Step 1, select a university, then view Step 2 form shell and “Coming soon” behavior.

**Acceptance Scenarios**:

1. Given Step 1, When viewing the card, Then a list control (e.g., dropdown/search mock) is present but non‑functional.
2. Given Step 1, When clicking “Your university isn’t here?”, Then an explanation page loads with options to Contact, Return to Sign‑Up, or go Home.
3. Given Step 1, When selecting any option (mock), Then Step 2 loads with labeled fields and a primary button that does not submit and shows a benign “Coming soon” state.
4. Given Step 2, When using the Back affordance, Then the user returns to Step 1.

---

### User Story 5 - Login and Forgot Password Placeholders (Priority: P2)

Visitors reach the Login page with non‑functional fields: “Email or Username”, “Password”, a “Remember me” checkbox, a “Forgot Password?” link to a placeholder recovery page, and guidance to Sign‑Up.

**Why this priority**: Establishes the authentication entry point and recovery expectations ahead of real functionality.

**Independent Test**: Load Login directly; verify fields and controls; follow “Forgot Password?” to its page; submit to see benign message; return to Login.

**Acceptance Scenarios**:

1. Given Login, When viewing the form, Then inputs for “Email or Username” and “Password” and a “Remember me” checkbox are present and non‑functional.
2. Given Login, When clicking “Forgot Password?”, Then a recovery placeholder page loads with “Email or Username”, and on submit shows “Check your inbox soon” while staying on the page.
3. Given the recovery page, When clicking “Back to Log in”, Then the Login page loads.
4. Given a desktop viewport (≥1024px), When loading Login, Then the layout approximates the approved login mockup used during planning (using the paired login reference component from that design pass as structural guidance): brand mark above a centered small card with heading “Login”, labeled fields, a full‑width primary login button, and below the card the “Need an account? Sign up” link outside the form; on small screens, spacing adjusts but structure remains.

---

### User Story 6 - Sign‑Up Prompt Modal from Login (Priority: P3)

From Login, clicking “Need an account? Sign up” first shows a non‑blocking modal reminding users that accounts require university participation; closing the modal routes to Step 1 of “Sign up with Your University”.

**Why this priority**: Prevents confusion by reinforcing eligibility before sign‑up begins.

**Independent Test**: On Login, click the sign‑up prompt; confirm modal copy, dismiss via Escape or outside click, then confirm routing to Step 1.

**Acceptance Scenarios**:

1. Given Login, When clicking “Need an account? Sign up”, Then a modal appears with the eligibility reminder and clear close controls.
2. Given the modal, When pressing Escape or clicking outside, Then the modal closes and the user is routed to Step 1 of the “Sign up with Your University” flow.

---

### Edge Cases

-   Back/close from Sign‑Up or Login returns to the previous context; if no history exists, goes to the landing page.
-   Keyboard‑only users can reach and operate all interactive elements, including closing the modal and activating primary buttons (which only show “Coming soon”).
-   Small screens (down to typical mobile portrait) maintain centered layouts without horizontal scroll; content remains readable.
-   “Your university isn’t here?” explanation allows navigation to Contact and then a clear path back to Step 1 without starting over.
-   Re‑loading any page in the flow keeps the user on the same page (no redirects elsewhere).

## Requirements _(mandatory)_

### Functional Requirements

-   **FR-001**: Landing page MUST display “Log in” and “Sign up” CTAs in both navbar and hero.
-   **FR-002**: Clicking “Sign up” from any landing placement MUST route to the Sign‑Up page.
-   **FR-003**: Clicking “Log in” from any landing placement MUST route to the Login page.
-   **FR-004**: Sign‑Up page MUST show a centered primary card with explanatory copy and the system logo visually present to the right of the card content.
-   **FR-005**: Sign‑Up page MUST present two primary actions in order: (1) “Register a University” with helper “Bring Proficiency to your institution.” and (2) “Sign up with Your University” with helper “Your university already uses Proficiency? Create your account here.”
-   **FR-006**: Sign‑Up page MUST include a link “Already have an account?” that routes to Login.
-   **FR-007**: Selecting “Register a University” MUST open a dedicated placeholder page confirming institutional onboarding intent and stating full registration is in the next release, with a link to Contact.
-   **FR-008**: Selecting “Sign up with Your University” MUST open Step 1 with a non‑functional university selection control and a link “Your university isn’t here?”.
-   **FR-009**: The “Your university isn’t here?” link MUST route to an explanation page with options to “Contact us”, “Return to Sign up”, and “Go to Home”, with “Return to Sign up” emphasized.
-   **FR-010**: From the explanation page, choosing “Contact us” MUST route to the existing Contact page; returning from Contact MUST bring the user back to Step 1.
-   **FR-011**: After any selection in Step 1, Step 2 MUST display a non‑functional registration form shell with labels, fields, and a primary button.
-   **FR-012**: Step 2’s primary button MUST display a benign “Coming soon” state and MUST NOT submit or navigate away.
-   **FR-013**: Login page MUST include fields labeled “Email or Username” and “Password”, a “Remember me” checkbox, a primary “Log in” button, and a “Forgot Password?” link; clicking the “Log in” button MUST show a benign “Coming soon” state and MUST NOT submit or navigate away.
-   **FR-014**: “Forgot Password?” MUST route to a placeholder recovery page with a single “Email or Username” field and a submit button.
-   **FR-015**: Submitting the recovery placeholder MUST show “Check your inbox soon” feedback and MUST keep the user on the page; include a “Back to Log in” link that returns to Login.
-   **FR-016**: Login page MUST include “Need an account? Sign up” outside the main form; clicking it MUST first show a non‑blocking modal explaining eligibility.
-   **FR-017**: The modal MUST be dismissible via Escape or clicking outside and, upon close, MUST route the user to Step 1 of the “Sign up with Your University” flow.
-   **FR-018**: All new pages MUST retain consistent header and footer elements as on the landing page, including a link to Home.
-   **FR-019**: All new pages MUST include a visible Back control that returns to the previous context without a full reload; if no history exists, go to Home.
-   **FR-020**: All interactive controls in this phase MUST be non‑destructive and MUST NOT persist data, authenticate, or send messages.
-   **FR-021**: All pages MUST provide visible focus states, logical focus order, and full keyboard navigability for the primary flow.
-   **FR-022**: All pages MUST be responsive and usable across common viewport widths from small mobile to desktop, avoiding horizontal overflow.
-   **FR-023**: The “Your university isn’t here?” explanation page’s copy MUST include these points: (a) the university may not be registered yet, (b) it may still be under setup or review, and (c) if the university should appear but doesn’t, the system may be experiencing an issue.

-   **FR-024**: Sign‑Up page layout MUST approximate the approved sign-up mockup used during planning: on large screens, two‑column composition with content left and logo/visual right; on small screens, stacked; primary vs. secondary action styling must be clearly distinguished with accessible focus states.

-   **FR-025**: Login page layout MUST approximate the approved login mockup used during planning; the paired login reference component from that design pass may serve as structural guidance when using shadcn/ui primitives; include brand above the card, heading, labeled inputs, full‑width primary button, and the “Need an account? Sign up” link outside the form.

### Key Entities _(include if feature involves data)_

-   **Visitor**: A person exploring Proficiency (prospective student, faculty, or admin) who is not yet authenticated; interacts with landing, Sign‑Up, Login, and placeholder flows.
-   **University (conceptual)**: Represents an institution selectable in the Sign‑Up flow; no data is stored in this phase; exists only as illustrative options.
-   **Contact Inquiry (conceptual)**: Represents a message initiated via the Contact route when a university is missing; in this phase, only navigational linkage is required.

## Dependencies & Assumptions

-   The public landing page, header, and footer already exist and remain consistent across new pages.
-   A Contact page/route already exists and is reachable for inquiries.
-   No authentication, authorization, data persistence, or email sending occurs in this phase; controls are illustrative only.
-   Basic branding assets (e.g., system logo) are available for display alongside Sign‑Up content.
-   “Back” controls use the user’s prior navigation context; if none exists, they go to the landing page.

## Success Criteria _(mandatory)_

### Measurable Outcomes

-   **SC-001**: From the landing page, users reach Login or Sign‑Up in 2 clicks or fewer; verified by walkthrough on desktop and mobile.
-   **SC-002**: 100% of primary action buttons in placeholder flows display “Coming soon” feedback within 0.5 seconds and do not navigate away or submit.
-   **SC-003**: Keyboard‑only users can complete each primary journey (Landing → Login, Landing → Sign‑Up → either path, Login → Forgot Password, Login → Sign‑Up Step 1 via modal) without using a mouse.
-   **SC-004**: All pages show a visible focus indicator for interactive elements and maintain logical focus order during navigation and after modal close (focus returns sensibly to the next context).
-   **SC-005**: Layout remains usable without horizontal scrolling across typical mobile (≥320px) through desktop widths; text and controls remain readable and accessible.
-   **SC-006**: “Back” controls return to the previous context on all new pages; if no prior page exists, they take users to the landing page.
-   **SC-007**: In usability checks, at least 80% of users correctly choose between “Register a University” and “Sign up with Your University” based on the on‑page copy without assistance.
-   **SC-008**: Every page in this flow provides at least one clear path to Home, Login, or Sign‑Up (no dead ends); verified by link audit.
