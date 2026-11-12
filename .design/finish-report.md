# Design-system consistency fixes

Implemented the existing audit while retaining the page structure, navigation, financial color roles and workflows.

| Finding | Change                                                                                                                                                                                                                                                                      |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DS-01   | Added shrinkable card/grid children and local chart/table scrolling. Positioned scroll containers so offscreen accessible labels stay contained; wrapped the chart's accessible data table in a visually hidden container. Tabs and filters remain usable at narrow widths. |
| DS-02   | Checkpoint actions wrap; page actions, card headers and Settings headers also wrap.                                                                                                                                                                                         |
| DS-03   | Overview and Reports month controls both use the standard 36px field height. Category expand/collapse uses the shared compact Button.                                                                                                                                       |
| DS-04   | Account/person creation and Settings editors share identity and opening-balance fields. Account type is consistently named and positioned. Quick creation retains its existing limited scope and validation.                                                                |
| DS-05   | Overview, Accounts and Reports use a shared MetricCard with 20px padding and consistent label/value/hint spacing. Net worth keeps its emphasis.                                                                                                                             |
| DS-06   | Dashboard lists use bounded previews with natural card heights rather than counts and clipping calculated from unrelated cards. Removed the forced blank filler and fixed-height overflow clipping.                                                                         |
| DS-07   | Disabled passcode preview uses the same Switch track and thumb as active switches.                                                                                                                                                                                          |
| DS-08   | Category and history empty views use shared EmptyState density variants; empty category rankings now explain why no content appears.                                                                                                                                        |
| DS-09   | Buttons and fields share a control-radius token, including in Glass.                                                                                                                                                                                                        |
| DS-10   | Reserved a stable document scrollbar gutter.                                                                                                                                                                                                                                |

## Verification

- TypeScript and source lint checks pass.
- Production build passes.
- All 121 database tests pass (304 tests total).
- All 183 frontend tests pass with two workers. Default concurrency caused interaction test timeouts on this machine; no timeout thresholds were changed.
- Direct Chrome browser checks passed 64 route/viewport combinations: main routes, all report tabs and all Settings sections at 320, 390, 768 and 1280 CSS px. No document-level horizontal overflow in those checks.
- Browser measurements confirm 36px month controls and 20px summary-card padding on both Overview and Reports.
- Captured clean after screenshots for Overview and the narrow checkpoint panel; compared against existing before captures. Shared preview automation timed out, so verification used an isolated local headless Chrome profile. No app data was submitted or edited.
- Repository-wide formatting check is blocked by existing formatting differences in the import prompt and database migration metadata; those unrelated files were left unchanged. Source formatting passes.

This is a scoped visual consistency pass, not a complete accessibility certification. Table/chart overflow is intentionally local; quick and full ledger editors intentionally retain different field availability.
