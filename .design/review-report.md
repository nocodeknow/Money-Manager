# Settings review: Client access and Agent imports

Date: 2026-11-19. Scope: `/settings?section=clients` and `/settings?section=imports`, desktop and laptop only. Other Settings sections and app navigation are excluded from redesign recommendations.

## Method and limitations

Inspected both components, their Settings container, shared form and layout components, and existing component tests. The production preview opened at 1280×800 but redirected to sign-in. Screenshot capture failed with “The browser is not producing screenshot frames.” A read-only DOM inspection confirmed the sign-in gate. The temporary tab was closed. No credentials were requested, no production records were changed, and no product UI was edited.

This is a source-based interaction and information-architecture review, not a verified visual audit. Overflow, actual contrast, exact fold position, rendered line wrapping, zoom and keyboard walkthroughs remain unverified. Layout crowding is an inference from the fixed column structure, not an observed clipping defect.

## Executive read

Both screens expose too many kinds of work at the same time. The highest-value correction is progressive disclosure: Client access should first help the owner identify a client, while Agent imports should first explain connection and delivery status; forms, recovery actions and token administration should appear when needed.

Preserve the current typography, colors and overall Settings navigation. More cards, badges, decorative icons or a new visual theme would add complexity without addressing the information hierarchy.

## What works

- Shared Button, Field, Input, Select, Switch, Modal and SettingsSection/SettingsGroup primitives already exist; reuse them.
- Client access has a clear one-person-ledger contract and separate loading, cloud-only, error and success states.
- Client inputs receive accessible IDs through FieldContext; missing explicit IDs on Input are not a labeling defect.
- Agent imports explains that approval in Inbox precedes balance changes. Preserve that concise trust statement.
- Agent token revocation already requires confirmation, and token display is one-time. Preserve those behaviors.
- Existing component tests cover client assignment/invitation, import pause, error retry and credential management. These do not establish visual quality.

## Source-based scorecard

Scores are qualitative editorial judgments on inspected structure, not measured usability results. Scale: 0 broken, 1 weak, 2 mixed, 3 strong, 4 excellent. Do not average them.

| Dimension                                                 | Score      | Reason                                                                                                                                           |
| --------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Information hierarchy                                     | 2 / 4      | Primary and exceptional tasks are exposed together on both surfaces.                                                                             |
| Task flow                                                 | 2 / 4      | Client management is form-first; Gemini setup competes with optional token administration.                                                       |
| Component consistency                                     | 2 / 4      | Agent imports uses shared Settings sections; Client access implements a separate header, split layout and checkbox stack.                        |
| Content clarity                                           | 2 / 4      | Correct domain concepts are present, but “registration / reset” and technical connection instructions ask users to interpret multiple workflows. |
| Colors, contrast, typography in context, performance feel | Not scored | Rendered evidence unavailable.                                                                                                                   |
| Keyboard access, zoom, long content                       | Not scored | Tests and source do not replace an interactive visual/accessibility walkthrough.                                                                 |

Hierarchy and task flow matter most here: the owner should identify a client or determine import status without reading administrative setup instructions.

## Findings

All are MEDIUM: confirmed structural or interaction issues, with no verified HIGH accessibility or data-loss finding.

| ID    | Area                                                 | Location / evidence                                                                                                                                  | Current behavior                                                                                                                                                                                       | Proposed correction                                                                                                                                                                                                                                                                                                        | User impact                                                                                                                                                                                  |
| ----- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CA-01 | Client access: default composition                   | [src/features/settings/client-access.tsx:96](</home/suganthan/Files/Projects/Money Manager/src/features/settings/client-access.tsx:96>) and `:144`   | A permanent 240px client list sits beside a full editor; no selection defaults to the New client form even when clients already exist. Settings already has its own navigation column.                 | Default to a calm client list showing name/email, assigned ledger and access status. Use one Add client action. Open the existing shared Modal for adding/editing, with a constrained form width.                                                                                                                          | Reduces simultaneous content and lets the owner answer “Who has access?” before entering an edit workflow.                                                                                   |
| CA-02 | Client access: action hierarchy                      | [src/features/settings/client-access.tsx:245](</home/suganthan/Files/Projects/Money Manager/src/features/settings/client-access.tsx:245>) and `:254` | Save, registration/reset, sign-out and removal appear in one continuous form area. Removal executes immediately and uses an ordinary secondary button. Saving also revokes sessions and invites.       | Keep one primary Save action and an explicit Cancel. Present invitation creation separately with state-specific wording: Create invitation or Reset password. Put sign-out and removal in an access-management area with confirmation explaining consequences. Preserve the session/invite revocation warning beside Save. | Distinguishes ordinary changes from actions that disrupt access and reduces accidental activation. Ledger preservation means this is not a confirmed irreversible financial-data-loss issue. |
| CA-03 | Client access: draft switching                       | [src/features/settings/client-access.tsx:57](</home/suganthan/Files/Projects/Money Manager/src/features/settings/client-access.tsx:57>) and `:105`   | Selecting another client or Add client replaces draft state without a dirty-state check.                                                                                                               | Track whether the editor differs from its saved state. Before replacing or dismissing a changed draft, let the owner keep editing or discard changes.                                                                                                                                                                      | Avoids losing partially entered assignments and sign-in settings.                                                                                                                            |
| AI-01 | Agent imports: primary versus advanced setup         | [src/features/settings/agent-import.tsx:80](</home/suganthan/Files/Projects/Money Manager/src/features/settings/agent-import.tsx:80>) and `:119`     | MCP address, Gemini instructions, token creation form and token list are all present together. The token form defaults to “Gemini agent” even though the description says Gemini uses sign-in instead. | Make the normal connection path a single Connect agent area with address and Copy address. Keep a short Gemini-specific instruction. Put optional token credentials behind an Advanced / Token credentials disclosure. Use a neutral token-name example instead of implying Gemini requires a token.                       | Removes an unnecessary decision from normal Gemini setup and makes advanced administration available on demand.                                                                              |
| AI-02 | Agent imports: repeated status and competing columns | [src/features/settings/agent-import.tsx:66](</home/suganthan/Files/Projects/Money Manager/src/features/settings/agent-import.tsx:66>) and `:80`      | The switch says Enabled/Paused and a separate badge says Accepting entries/Imports paused. Delivery history shares a 3:2 column arrangement with setup content.                                        | Use one status row with the existing switch and concise last-activity text. Keep delivery errors immediately visible. Put setup below it in a single main content column, with detailed timestamps in a secondary activity disclosure if needed.                                                                           | Lets returning owners check health quickly and gives connection fields a more stable reading width. Does not assume measured clipping.                                                       |
| AI-03 | Agent imports: one-time token completion             | [src/features/settings/agent-import.tsx:160](</home/suganthan/Files/Projects/Money Manager/src/features/settings/agent-import.tsx:160>)              | Creation injects a large persistent token block into the page; Done dismisses it even when copying has not succeeded.                                                                                  | Use the existing Modal for the one-time token result, with Copy token and an explicit “I’ve saved it” action. Preserve manual copy as a fallback and require acknowledgement before discarding the only display. Keep permission details near this action.                                                                 | Keeps rare setup details from changing the whole page and reduces accidental loss of a newly created credential.                                                                             |

## Recommended composition

### Client access

1. Shared SettingsSection header: Client access; one sentence explaining assigned-ledger visibility; Add client as the single primary action.
2. An unboxed, scan-friendly list of clients: identity, ledger, status, and a clearly labeled edit action. Do not add summary counters or a separate client-sidebar card.
3. Existing Modal for add/edit. Order: name and email, assigned ledger, sign-in methods, access status. Use existing Field/Select/Switch components where appropriate; keep sign-in choices independently selectable.
4. Separate invitation and exceptional access-management actions from ordinary form submission. Protect changed drafts and explain revocation effects.
5. Empty state with one Add client action, not an empty list beside a permanently open editor.

### Agent imports

1. Shared SettingsSection header and one concise enabled/paused row.
2. One Connect agent block: server address, Copy address, short sign-in instruction. This is a setup address, not proof that a specific agent is connected.
3. Quiet activity text showing last check and last import. Do not claim “Connected” from `enabled`: the current API has no verified connection-status field. Keep a real delivery error visible even with advanced content collapsed.
4. Advanced token credentials disclosure containing creation and existing tokens. Show active token count only if useful for the limit; no dashboard-style metric cards.
5. Existing Modal for one-time token reveal and existing confirmation pattern for revocation.

## Prioritized plan

- **Now:** CA-01 and AI-01. Reduce simultaneous tasks before changing decorative styling.
- **Next:** CA-02/CA-03 and AI-02/AI-03. Clarify commitment, protect drafts and simplify exceptional states.
- **Later:** Verify actual desktop/laptop layouts at 1280×800 and 1440×900, 200% zoom, long client names/emails, multiple clients and tokens, empty states, failed delivery and one-time token copy failures. Adjust spacing only from rendered evidence.

## Checks executed

- Read-only production preview navigation and DOM inspection: reached sign-in, so the two authenticated screens were not visually inspected. Screenshot capture failed; tab closed.
- Inspected the two target components, their Settings containers, shared controls and existing tests.
- `npx vitest run src/test/client-access.test.tsx src/test/agent-import.test.tsx` under Node 22.23.3: **6 tests passed across 2 files**.
- No application changes, new dependencies, tests or deployment were introduced by this audit. Earlier local badge and keyboard work was left intact.

## Rejected directions and verification gaps

- No redesign of other Settings sections or global navigation: explicitly outside scope.
- No mobile work: this app targets desktop/laptop.
- No new color palette, font, shadows or card grid: no evidence these solve the task hierarchy problem.
- No claimed missing input labels: FieldContext supplies them.
- No “Connected” badge inferred from imports being enabled: it would overstate what the data proves.
- No confirmed overflow or contrast findings without screenshots/computed visual checks.
- Existing registration/reset behavior needs state-aware copy without changing invitation security semantics. A design change must retain expiry, single use and revocation behavior.

## Verdict

**Needs changes**, scoped to information hierarchy and interaction design on these two screens. Rendered visual/accessibility approval remains pending authenticated desktop verification.

## Implementation follow-up

The owner approved the recommendations. All six findings are implemented in the two target components:

- CA-01: shared SettingsSection header, client list, one Add client action, modal add/edit.
- CA-02: separate invitation/recovery and collapsed access management; explicit sign-out/removal confirmations; unchanged-save disabled to avoid unnecessary session revocation.
- CA-03: draft protection on modal dismissal, page navigation and browser unload. The navigation regression verifies Keep editing retains the draft and Discard changes proceeds.
- AI-01: primary connection block with Copy address; advanced token credentials collapsed by default; neutral token name.
- AI-02: one enabled/paused switch row, quiet activity dates and always-visible delivery failures.
- AI-03: token reveal in the existing Modal, manual-copy recovery and explicit saved-token acknowledgement before dismissal. Navigation/unload is protected until acknowledged.

Verification: `npm run check` passed on Node 22.23.3: 251 frontend, 143 server/database and 45 Cloudflare tests (439 total), plus all type checks, ESLint, formatting and the production asset build. The two target test files contain 10 passing tests. No dependencies or backend/schema changes were needed.

A local Vite preview with a temporary read-only synthetic API loaded both target routes at 1280×800. Browser DOM/layout inspection confirmed the client-list default, modal editor and default-collapsed advanced settings; both routes had no horizontal document overflow. The client editor's measured bounds fit within the viewport. The Agent imports panel ended around y=606px in the 800px viewport. Screenshot capture remained unavailable with the preview's “not producing screenshot frames” error; these checks do not establish visual contrast, screenshot quality, 200% zoom or all long-content states. The temporary preview tab and both local servers were closed.

Product changes remain local and are not deployed. Earlier local badge and keyboard changes are preserved. Other Settings screens were not edited.
