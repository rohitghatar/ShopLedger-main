# ShopLedger workshop repair report

Initial workshop repairs were verified on 9 December 2026; the subsequent review and remediation were completed on 10 December 2026 (Asia/Calcutta). Project commands ran in `D:\Shop Ledger\ShopLedger-main`.

**Current status:** All 14 findings from the subsequent review are fixed. The final application suite passes **107 tests with zero failures**, and disposable HTTP and native persistence checks pass. The original shop database remains unchanged. See the [engineering review and remediation report](remaining-checks-report.md) for the final findings register, verification evidence, compatibility notes and operational limits.

The ticket results and 19-test verification record below describe the initial workshop repair stage. They are retained as historical evidence; the linked engineering report records the final verification state.

Subsequent [public demo preparation](public-deployment.md) adds seven hosting tests, bringing the current suite to **114 passing tests**. Hosting configuration is prepared; an actual public deployment remains pending.

## Results

| Check | Before | After |
| --- | --- | --- |
| Mixed 5/12/18% invoice, subtotal ₹1,500, no coupon | GST ₹270 | GST ₹175 |
| SAVE10 on ₹2,000 of 18% goods | Invoice discount ₹236, total ₹2,124 | Discount ₹150, total ₹2,183, agrees with checkout |
| Cross-year order history | 31 Dec 2025 ahead of Feb/Jan 2026 | Feb 2026, Jan 2026, Dec 2025 |
| January 2026 range | Also included February | January only, inclusive boundaries |
| Settlement of string `50`, existing settled 20 | `2050`; balance -₹1,050 | 70; balance ₹930 |
| Exact last sellable unit | HTTP 409 | HTTP 201 |
| Cancellation | Physical stock stayed deducted | Physical stock restored, wholesale holds preserved |
| Repeated cancellation | Existing guard rejects it | HTTP 400; no duplicate restock/debit reversal |
| Synthetic HTTP reconciliation | Five mismatches | Zero mismatches |
| Original database, read-only reconciliation after repair | Not used as a test fixture | All eight active orders match; total variance ₹0 |

## Ticket 1 — Invoice and GST

Changed `lib/invoice.js` to use `pricing.computeTotals` and map its line figures into the existing printable row shape. This shares checkout's HSN/rate resolution, coupon normalization, eligibility, caps, proportional discount and rounding. No change to tax.js, pricing.js or coupon rules was needed. The no-coupon 18% case remains correct.

Characterization: 4/4 passed before editing production code. Correct-behavior regressions then produced 4 failures and 1 pass. After the fix, all 5 passed, including a matrix of coupon/rate/rounding cases. Printable invoice screenshot shows ₹150 SAVE10 discount, ₹333 tax and ₹2,183 total without the mismatch notice.

## Ticket 2 — Order history and Khata

Changed `lib/dates.js` to produce year-first comparison keys for display/ISO inputs, retaining display dates in saved records and adjusting fiscal-year parsing. `orders.list` uses those keys for a stable newest-date-first sort. Existing search/status filters and the underlying order array are preserved.

`lib/ledger.js` validates finite positive numeric/string settlement inputs, converts them before adding, defaults missing settled totals to zero and rounds monetary totals. The route's audit entry uses the normalized settlement amount. Invalid values return an error before mutation.

Characterization: 5/5 passed. Regressions produced 6 failures and 2 passes. After the fix, all 8 passed. Browser verification showed the January filter returning only January, and an additional ₹25 settlement changing settled total 70 → 95 and balance ₹930 → ₹905.

## Ticket 3 — Stock and cancellation

Changed `lib/inventory.js` to allow quantity equal to sellable stock, while rejecting greater quantities. Release now resolves saved line `id` and restores physical `stock`, preserving wholesale `reserved` units. The existing cancellation guard in orders.js already ensures this occurs only once; its comment was clarified rather than adding redundant state.

Characterization: 4/4 passed. Regressions produced 3 failures and 3 passes. After the fix, all 6 passed. The browser placed an order for the last sellable unit, showed depletion, then cancellation restored physical stock to 3, reserved to 2 and sellable to 1. Khata debit reversal and duplicate cancellation were checked through domain tests and HTTP.

## Verification and preservation

- `npm test`: **19 passed, 0 failed**. Uses only node:test and node:assert/strict with in-memory fixtures and no reads/writes of data/db.json.
- Baseline source was copied before repairs to `D:\Shop Ledger\.workshop-verification\baseline`. HTTP checks compared that copy with the final runtime copy, using an in-memory store replacement.
- Existing runtime dependencies were installed only in `D:\Shop Ledger\.workshop-verification\runtime`, with scripts disabled and lock-file generation disabled. Node's system CA option resolved the local certificate-chain issue without disabling certificate verification.
- Original `data/db.json` SHA256 before and after: `5EB8A81A552CA87E4D0A1A5C78AE0312AF93E45CB70F490470A761460C141B09`.
- Original package-lock.json was absent and remains absent. Original project dependencies were not installed. No test dependencies were added.
- Reviewed the source changes against the baseline, checked the SVG visually, exercised API success/error paths and inspected the affected screens. Browser console check returned no warning/error entries.
- `evidence/final-tests.txt` records the final suite. `evidence/baseline-results.json` and `evidence/runtime-results.json` record HTTP comparisons before subsequent manual browser actions.
- The verification runner is `D:\Shop Ledger\.workshop-verification\verify.cjs`. With NODE_PATH pointing to runtime/node_modules, run `node verify.cjs --baseline` or `node verify.cjs` from that folder. `--serve` runs a loopback-only fixture app on port 3137 for screen verification; all writes remain in memory.

## Evidence

- [Activation results](evidence/activation-results.png) — screenshot of a text report generated from the verified commands, not a terminal capture.
- [January date filter](evidence/january-filter.png).
- [Numeric Khata settlement](evidence/khata-settlement.png).
- [Last-unit order](evidence/last-unit-purchased.png).
- [Cancellation stock restoration and balanced reconciliation](evidence/cancelled-stock-and-gst.png).
- [Capped printable invoice](evidence/capped-invoice.png).
- [Architecture](architecture.svg) and [code walkthrough](code-walkthrough.md).

## Review limits and remaining external steps

Historical data was not repaired or rewritten. The initial review identified duplicate-line validation, order status validation, authentication, browser escaping, historical pricing snapshots and atomic persistence as follow-up work. These are now addressed by the follow-up repairs below. Invoice consistency follows this app's checkout rules and is not a review of current tax law. Equal-date orders preserve stored sequence because there is no time-of-day field.

Reviewed the [workshop slides](https://codex-workshop-jayan.radiantbuffalo1.chatgpt.site/): activation submission is required for certificate eligibility, and the guide says its Google Form requires sign-in; participant fields beyond sign-in are marked unverified. The local activation evidence is ready. The actual form has not been opened, filled or submitted, and no certificate or prize eligibility is claimed. Participant details and the user's direction are required before external submission. Promotion, payment and the one-month challenge are separate from these repairs.

## Follow-up repairs

The subsequent remaining-checks review and repairs are complete: **all 14 additional grouped issues are fixed and the final main suite passes 107 tests**. Disposable HTTP and native persistence checks also pass. See [remaining-checks-report.md](remaining-checks-report.md) for the original findings, implemented repairs and preservation evidence.

The main app now includes combined duplicate-item stock checks, status/payment validation, shared cart validation, valid calendar-date filtering, historical pricing snapshots for new orders, checkout and settlement retry protection, administrator/cashier sign-in, CSRF protection, safe HTML rendering, and protected database persistence.

The final main suite passes **80 tests**. Separate disposable HTTP checks cover anonymous denial, sign-in, role permissions, CSRF, checkout/cancellation, payment retries, invoice rendering, administrator export and credit-limit boundaries. Browser-state tests additionally cover logout across tabs, late-response rejection, account switching, history restoration, invoice-tab privacy and invalid-limit display. Credit limits now consistently use ₹5,000 for missing/null settings, preserve explicit zero, normalize valid monetary values, and reject invalid settings. Native filesystem checks in a disposable directory verify competing processes, interrupted writes, backup recovery, and active/stale lock handling. These native checks never use the original shop database as a fixture.

Original database SHA256 remains `5EB8A81A552CA87E4D0A1A5C78AE0312AF93E45CB70F490470A761460C141B09`; its only original data file is still `data/db.json`. No real accounts, database backup/lock, dependency installation or package lock were created in this project during verification.

Account setup, permissions and recovery procedures are documented in [security-and-recovery.md](security-and-recovery.md). A real administrator must choose a password with the local account setup command before using the main app. The running verification demo has separate temporary accounts and synthetic persistent data outside this project. Historical orders without original pricing snapshots retain a visible limitation notice, and backup recovery can require reconciling activity newer than the last-good backup.
