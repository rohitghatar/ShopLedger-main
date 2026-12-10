# ShopLedger workshop checklist — current status

## Preparation

- [x] Verify Node.js, npm, Git, Python, OS and shell; capture results.
- [x] Confirm extracted project and run project commands from ShopLedger-main.
- [ ] Optional certificate activation form: awaiting participant details, Google sign-in and direction to submit.

## Understand and map

- [x] Read source before installing dependencies or starting the app.
- [x] Explain app, map modules and trace an order through calculations and persistence.
- [x] Identify verified risks and distinguish assumptions.
- [x] Create and visually review docs/architecture.svg with ticket modules highlighted.
- [x] Create and review AGENTS.md (the /init deliverable was authored directly).

## Ticket 1 — Invoice and GST mismatch

- [x] Add test/invoice.test.js for current behavior, mixed slabs, coupons, caps and correct existing case.
- [x] Reproduce discrepancies in the baseline temporary copy.
- [x] Show failing regressions, then fix lib/invoice.js within scope.
- [x] Verify GST, eligibility, ₹150 cap, rounding and checkout agreement.

## Ticket 2 — Order history and Khata

- [x] Add test/orders-ledger.test.js for sorting, filtering and settlement characterization.
- [x] Reproduce date comparison and string-concatenation failures.
- [x] Show failing regressions, then fix allowed date/listing/ledger/customer route code.
- [x] Verify newest-date-first order, inclusive ranges, numeric settlement totals and balances.

## Ticket 3 — Stock and cancellation

- [x] Add test/inventory.test.js for boundaries, reservations and cancellation.
- [x] Reproduce last-unit rejection and missing physical stock restoration.
- [x] Show failing regressions, then fix inventory and review cancellation guard.
- [x] Verify exact-stock purchase, insufficient-stock rejection, restoration, wholesale holds and repeated cancellation.

## Rules applied to every ticket

- [x] Built-in node:test and node:assert; no additional test dependencies.
- [x] In-memory test fixtures; tests never read or write data/db.json.
- [x] Passing initial characterization tests with suspicious cases labeled CURRENT BEHAVIOUR:.
- [x] Failing correct-behavior regressions demonstrated before fixes; final assertions updated to corrected behavior.
- [x] All tests run after each ticket, changes reviewed, original database hash and lock-file state preserved.

## Finish

- [x] Install existing dependencies in disposable runtime copy only.
- [x] Verify affected APIs and screens, capture screenshots, inspect browser errors.
- [x] Prepare report, before/after evidence and final test output.
- [x] Review workshop submission requirements.
- [ ] External submission: not performed; participant identity/sign-in and direction needed. Optional promotions/challenge excluded.

Detailed results and evidence links: [workshop-report.md](workshop-report.md).

## Subsequent remaining-checks review

- [x] Complete specialist accounting/inventory, authentication/browser, persistence/CLI, API-boundary and dependency checks.
- [x] Rerun the 80-test main regression suite and the 20-test additional review suite.
- [x] Record 14 additional grouped issues with evidence and required fixes in [remaining-checks-report.md](remaining-checks-report.md).
- [x] Repair all 14 newly discovered issues; final main suite passes 107 tests, plus disposable HTTP and native storage checks. See the report's repair verification section.
