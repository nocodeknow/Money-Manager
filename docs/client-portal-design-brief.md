# Money Manager — client portal design handoff

Use this document as the prompt for a new design. Create the client portal from scratch. Previous layouts and the playground were rejected; do not reproduce them. The information and behavior below are requirements, while the design tokens provide a starting system. Decide the composition independently.

## Product and scope

Money Manager is a private ledger app. The owner manages transactions in a desktop/laptop admin workspace. Each client signs in to view exactly one assigned person ledger. The client portal must work well in a mobile browser, with a sensible larger-screen layout. Do not redesign the admin workspace for mobile.

The client's main tasks are to see their outstanding balance, read transaction descriptions, and find entries by search or date. Clients cannot create, edit, delete, or reassign transactions. This is a financial statement, not a dashboard requiring charts or invented statistics.

Design locally for review first. Do not publish or deploy until the owner approves.

## Required content and controls

| Area              | Content or control                | Behavior                                                                                                            |
| ----------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Identity          | Money Manager name/logo           | Compact product identity                                                                                            |
| Theme             | One borderless icon button        | Cycle System → Light → Dark on successive clicks; default System; no dropdown or surrounding bubble; persist choice |
| Account           | Sign out                          | Ends the client's session                                                                                           |
| Ledger identity   | Assigned person's/ledger's name   | Exactly one ledger; no ledger selector                                                                              |
| Current balance   | Amount and relationship           | “You owe”, “You are owed”, or “All settled”; compact presentation                                                   |
| Search            | Search description or amount      | Search the actual transaction description or numeric amount                                                         |
| Date filters      | All time, 7 Days, 15 Days, Custom | Default 15 Days; Custom reveals start/end dates; no 30 Days                                                         |
| Opening balance   | Amount and effective date         | Balance carried forward to the start of the selected date range; incorporate into the statement/table area          |
| Entries           | Date groups and transaction rows  | Specifications below                                                                                                |
| Read-only context | Brief explanation if needed       | Direct corrections to the admin; avoid a large explanatory section                                                  |

Do not add ledger selection, a person's-view toggle, Clear filters, a separate “Your ledger”/email/Refresh banner, a detached opening-balance card, or a “Showing X of Y matching” footer. Do not add passcode-lock or browser-session-duration settings. The summary should be compact, rather than a large balance card.

## Transaction table

Group entries by date. Display each date once above its group, formatted **18th Oct 2026**. Date is not a repeated column on every transaction.

There are exactly three visible columns:

| Column      | Display                                                                                              | Alignment                   |
| ----------- | ---------------------------------------------------------------------------------------------------- | --------------------------- |
| Description | Actual saved transaction description                                                                 | Left; takes remaining width |
| Amount      | Absolute net movement, two decimal places; red outflow or green inflow from the client's perspective | Right                       |
| Balance     | Running balance after that transaction, from the client's perspective                                | Right                       |

One transaction occupies **one line**. Do not introduce a second line for its date, direction, or other metadata. Long descriptions may truncate visually, but their full text must remain available accessibly and through a touch/keyboard-friendly reveal. Never truncate or wrap a numeric amount. For exceptional numbers, allow scrolling inside the table rather than causing the whole page to overflow.

Do not display currency symbols, arrows, direction icons, or literal “Inflow”/“Outflow” labels in transaction rows. Identify INR once in the table context or accessible caption. Direction labels may be provided invisibly for assistive technology. Use Indian digit grouping: `1,23,456.78`.

Default order is chronological, oldest first. Preserve date grouping when sorting amounts within a date. Searching/filtering/sorting must not recalculate historical running balances from the visible subset. Opening balance is based on date range before applying search. The current balance summary reflects the full ledger, not merely the search results.

## Balance and movement semantics

Existing API values use the owner's accounting orientation. Convert them at the presentation boundary:

```text
movement = debit - credit
displayed amount = absolute value of movement
movement > 0: red outflow (as requested for this portal)
movement < 0: green inflow

displayed running balance = -entry.balance
displayed opening balance = -owner-oriented carried-forward balance

negative displayed balance: client owes the owner
positive displayed balance: owner owes the client
zero balance: settled

statement.closingBalance > 0: “You owe” + absolute closingBalance
statement.closingBalance < 0: “You are owed” + absolute closingBalance
```

Use the net movement allocated to this client's ledger, not the full value of a transaction split across multiple people. Never infer movement direction from description wording. Do not change accounting signs just to fit the visual design.

## Starting design system

These colors and font are taken from the existing app. The sizing rules below are proposed foundations for the new design, not a requirement to reproduce its rejected layout.

| Semantic token          | Light     | Dark      |
| ----------------------- | --------- | --------- |
| Background              | `#FDFDFC` | `#111110` |
| Surface                 | `#FFFFFF` | `#191918` |
| Subtle surface          | `#F1F0EF` | `#222221` |
| Main text               | `#21201C` | `#EEECE7` |
| Secondary text          | `#63635E` | `#B5B3AD` |
| Divider                 | `#E2E1DE` | `#31312E` |
| Control border          | `#CFCECA` | `#494844` |
| Accent / primary action | `#008573` | `#12A594` |
| Inflow text             | `#008573` | `#0BD8B6` |
| Outflow / error text    | `#CE2C31` | `#FF9592` |

- **Typeface:** Manrope Variable, with system sans-serif fallback. Use the same family for all text and numbers.
- **Type scale:** 16px for entries, dates, controls, and labels; 14px only for secondary help; 24px for the main balance if emphasis is needed. Avoid a different font size for every element.
- **Weights:** 400 regular, 500 medium, 600 semibold. Establish hierarchy through spacing and weight before adding more sizes.
- **Numbers:** tabular numerals; right alignment; two decimal places; keep decimal positions consistent.
- **Spacing scale:** 4, 8, 12, 16, 24, 32px. Reuse these values throughout. Start with 12–16px outer gutters on phones.
- **Controls:** 44px touch targets; form text at least 16px on phones; consistent button/input height and padding.
- **Rows:** aim for compact 40–44px rows with comfortable reading space. Date grouping should save space rather than create oversized cards.
- **Geometry:** 8px control radius; up to 12px for a main containing surface; 1px dividers. Prefer a coherent statement surface to a separate card per transaction.
- **Elevation:** minimal; do not use decorative gradients, glass effects, oversized shadows, or unnecessary icon containers.
- **States:** consistent hover, selected, pressed, disabled, loading, and visible keyboard-focus styling. Use a clearly visible focus outline. Check text/control contrast in both themes.
- **Accessibility:** semantic headings and table structure, associated form labels, accessible icon names, keyboard use, reduced motion, readable zoomed text. Keep the requested color-only visible movement treatment while exposing direction to screen readers.

Reuse existing components when implementing in the repository: Button, Input, Field, Card, Th, DateRangePicker, ThemeProvider, Manrope, Lucide icons, and the existing color tokens. The stack is React, TypeScript, Tailwind CSS, and Vite; authentication uses Better Auth.

## Login and password screens

- Google sign-in, email/password, or both, according to the admin's settings for that client.
- Email and password fields; submit, loading, disabled, and error states.
- Private invitation/password setup screen: new password and confirmation, 12–128 characters, mismatch/error and success states.
- Password recovery uses an admin-issued setup/reset link. Do not invent a working self-service email recovery flow or public registration service.
- No passcode lock or session-duration selector.

## Admin access controls — preserve existing behavior

These are context for integration, not extra fields on the client statement:

| Field or action        | Requirement                                                        |
| ---------------------- | ------------------------------------------------------------------ |
| Client name            | Required                                                           |
| Exact email address    | Required; existing client's email is immutable                     |
| Assigned person ledger | Exactly one per client; no account/category assignment             |
| Access enabled         | Enable or suspend access                                           |
| Google enabled         | Allow the matching verified Google identity                        |
| Password enabled       | Allow email/password login                                         |
| Allowed methods        | At least one method when access is enabled                         |
| Setup/reset link       | Admin generates a private, single-use link; expires after 24 hours |
| Sign out all devices   | Revoke client sessions                                             |
| Remove access          | Remove permission without deleting financial entries               |

Each request must enforce the authenticated email's assignment on the server. One party must never see another party's ledger. Do not fetch all owner data and hide it with frontend filters. Keep the owner/admin experience separate.

## Available data contract

```ts
type PortalStatement = {
  id: string; // internal; do not display
  name: string; // assigned ledger/person name
  openedOn: string; // ISO date: YYYY-MM-DD
  openingBalance: number; // owner orientation
  closingBalance: number; // owner orientation
  entries: {
    id: string; // internal; do not display
    date: string; // ISO date
    description: string; // actual saved description
    debit: number; // this person's allocation only
    credit: number; // this person's allocation only
    balance: number; // owner orientation after this entry
  }[];
};
```

Do not invent categories, account names, payment methods, avatars, attachments, transaction status, or contact information absent from this contract. Do not expose private notes, other counterparties, split allocations belonging to others, edit history, backups, or owner totals.

## Synthetic fixture for the new design

Use fake data only. This fixture demonstrates repeated dates, different movement colors, and consistent arithmetic:

```json
{
  "id": "demo-client",
  "name": "Alex Morgan",
  "openedOn": "2026-10-01",
  "openingBalance": 2500,
  "closingBalance": 3250,
  "entries": [
    {
      "id": "demo-1",
      "date": "2026-10-18",
      "description": "Shared groceries",
      "debit": 750,
      "credit": 0,
      "balance": 3250
    },
    {
      "id": "demo-2",
      "date": "2026-10-18",
      "description": "Payment received",
      "debit": 0,
      "credit": 1000,
      "balance": 2250
    },
    {
      "id": "demo-3",
      "date": "2026-10-20",
      "description": "Shared dinner",
      "debit": 1000,
      "credit": 0,
      "balance": 3250
    }
  ]
}
```

Expected current summary: **You owe ₹3,250.00**. Displayed opening balance: **−2,500.00**. The first two rows share the heading **18th Oct 2026**. Row amounts/balances: red `750.00` / `−3,250.00`, green `1,000.00` / `−2,250.00`, red `1,000.00` / `−3,250.00`. Choose All time or the matching custom range for this fixture; do not alter date-filter semantics to force old sample entries into a recent range.

Also demonstrate: loading, load failure with retry, no assigned ledger, ledger with no entries, no filter matches, settled balance, client is owed money, long descriptions/names, very large amounts, both themes, and password errors. Confirm one-line rows and complete numeric values on a narrow phone viewport and at enlarged text sizes.

## Expected output from the design AI

Produce a fresh client statement design plus the sign-in and invitation/password screens, using this consistent system. Explain any proposed departure from a hard requirement before adopting it. Keep the first implementation local and reviewable, with realistic synthetic data and working controls. Do not add admin tools to the client's screen.
