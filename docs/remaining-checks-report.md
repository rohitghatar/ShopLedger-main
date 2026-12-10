# ShopLedger engineering review and remediation report

**Verification date:** 10 December 2026 (Asia/Calcutta)

**Application:** `D:\Shop Ledger\ShopLedger-main`

**Disposition:** All 14 findings from this review are fixed in the local application source. No findings from this review remain open.

## Outcome

Subsequent public-hosting preparation adds seven tests, bringing the current suite to **114 passing tests**. See [public-deployment.md](public-deployment.md) for that verification. The 107-test figures below record the completed remediation round.

The review identified two high-priority defects and twelve correctness or resilience defects across payments, authentication, pricing, browser state and database recovery. Repairs are implemented and covered by regression tests. The final application suite passes **107 tests with zero failures**, up from 80 tests before this repair round.

Separate verification exercised 22 HTTP rejection cases, normal billing and payment flows, retry behavior, cancellation, competing filesystem writers, interrupted saves and backup recovery. These checks passed. The original shop database remains byte-for-byte unchanged.

This is a local engineering verification result. Deployment, production traffic and historical data repair were outside the scope of this work.

## Scope and method

Three specialist reviews covered accounting/inventory, authentication/browser behavior, and persistence/account maintenance. The coordinating review covered API boundaries, dependency advisories and integration verification.

Confirmed defects were reproduced with synthetic fixtures. Correct-behavior regressions demonstrated failures before the relevant repairs; the corrected behavior is now tested in the application suite. Existing stock reservations, cancellation, access control, session handling and checkout/payment retry safeguards were checked for regressions.

Application tests use in-memory fixtures and a memory filesystem. HTTP verification runs a disposable source copy with an in-memory store replacement. Native persistence checks use separate synthetic files outside the application project. Browser response ordering is tested with controlled responses in browser-state simulations; this repair round did not include a new interactive browser walkthrough.

## Findings and implemented resolutions

All findings below are **fixed**. P1 denotes the two issues prioritized for monetary integrity or administrator password protection. P2 denotes the remaining correctness and resilience issues. These priorities describe the original findings, not outstanding risk ratings.

| ID | Priority | Original defect and conditions | Implemented resolution |
| --- | --- | --- | --- |
| 1 | P1 | A finite settlement such as `1e308` overflowed during rounding. Account totals became nonfinite and serialized as `null`. | Validate payment and resulting ledger values in safe integer paise before changing balances, records or sequence counters. Reject unsafe values without mutation. |
| 2 | P1 | A valid cashier login cleared the source failure bucket, allowing repeated administrator guesses when interleaved with successful cashier logins. | Apply bounded source and target-account failure buckets. Successful authentication removes only its own reserved attempt and retains earlier failures. Enforce fixed-window expiry. |
| 3 | P2 | Independent rounding of proportional discounts produced a one-paisa difference between line totals and the bill. Three 10.10 lines with WELCOME reproduced it. | Allocate discount in integer paise using deterministic largest-remainder distribution. Round line gross amounts consistently before aggregation. |
| 4 | P2 | Reconciliation checked total and tax only, allowing offsetting subtotal/discount discrepancies to appear matched. | Compare subtotal, discount, tax, total and line consistency. Return component variances and explain mismatches in the UI even when total variance is zero. |
| 5 | P2 | Cart resolution omitted catalog GST overrides. A server-owned zero-rate override displayed as 0% but checkout charged the 5% HSN fallback. | Carry the server-resolved GST rate into canonical cart lines. Continue excluding client-supplied prices and tax overrides. |
| 6 | P2 | Product inventory health used a hardcoded reorder default while the dashboard used configuration. | Share one effective reorder-level calculation across product responses and inventory summaries. |
| 7 | P2 | Late preview responses replaced newer totals or restored a nonzero total after Clear. | Version preview requests, ignore superseded responses and invalidate pending previews when clearing the cart. |
| 8 | P2 | Late order-history responses displayed results for an earlier filter while the latest filter remained selected. | Version history requests and reject superseded results and errors. |
| 9 | P2 | A malformed HTTP 201 checkout response cleared the cart and retry identity without a valid confirmation. This required an invalid success response. | Validate the returned order ID and total before accepting success. Retain the bill and request ID when completion cannot be confirmed. |
| 10 | P2 | Malformed queries, coupon/customer objects and settlement modes reached coercion or string operations and returned HTTP 500. | Validate types and allowed values before domain operations. Covered malformed inputs return HTTP 400 without saving changes. |
| 11 | P2 | Cash checkout accepted nonexistent customer references, discarded invalid text IDs and coerced array IDs. | Require an absent/null reference or a valid, correctly typed registered customer ID on every payment channel. |
| 12 | P2 | Unsupported settlement modes and object notes could be persisted. A malformed object note caused receipt rendering to throw. | Accept cash, UPI and NEFT; require text notes of at most 1,000 characters. Render legacy object metadata safely. The original reproduction did not demonstrate script execution. |
| 13 | P2 | Stored/imported data with stale counters could create duplicate IDs. Normal validated UI use was not shown to generate stale counters. | Check ID uniqueness within each collection and require counters greater than existing IDs on primary load, backup load and save. Reject invalid data without silently renumbering records. |
| 14 | P2 | Shallow validation accepted nested malformed records such as `orders: [null]`. A save could replace a functional backup with unusable data. | Validate nested shapes and critical monetary fields before accepting, saving or restoring data. Reject invalid updates and preserve damaged primary bytes during recovery. |

Implementation is concentrated in the [ledger](../lib/ledger.js), [authentication](../lib/auth.js), [pricing](../lib/pricing.js), [reconciliation](../lib/reports.js), [cart](../lib/cart.js), [inventory](../lib/inventory.js), [store](../lib/store.js), [browser application](../public/js/app.js), and affected API routes.

## Verification results

| Layer | Recorded result | What the result establishes |
| --- | --- | --- |
| Main regression suite | 107 passed; 0 failed | Existing coverage remains green, with 27 additional regressions covering this repair round. |
| Authenticated HTTP rejection matrix | 22 cases passed | Tested malformed values return expected 400/404 responses and leave the synthetic database unchanged. |
| Parsing and body-size limits | Malformed JSON: 400; oversized body: 413 | Invalid bodies are rejected and the server continues responding. |
| HTTP business flows | Passed | Preview agrees with checkout; checkout and settlement retries reuse saved identities; cancellation restores stock and reverses the debit once. |
| Native persistence | Passed | One competing writer succeeds while the other receives `DB_BUSY`; interrupted save preserves the primary; backup recovery preserves corrupt evidence; live locks remain and exited-worker locks can be cleared. |
| Dependency advisory snapshot | Zero reported advisories for 68 installed packages | The recorded npm audit found no known registry advisories for the Express 4.22.3/body-parser 1.20.9 snapshot. This is not an application security certification. |

The prior review's 20 passing characterization tests documented the presence of defects. They are historical evidence, not acceptance tests for the repaired application. The main regression suite and fixed HTTP runner establish corrected behavior.

### Regression coverage

| Test file | Coverage |
| --- | --- |
| [accounting-consistency.test.js](../test/accounting-consistency.test.js) | Discount allocation, reconciliation, GST overrides, reorder thresholds and product query validation. |
| [remaining-auth-browser.test.js](../test/remaining-auth-browser.test.js) | Throttling, response ordering, Clear behavior, malformed confirmations, legacy metadata and reconciliation explanations. |
| [remaining-validation.test.js](../test/remaining-validation.test.js) | Coupons, customer references, settlement metadata, overflow and cumulative balance limits. |
| [store-schema.test.js](../test/store-schema.test.js) | Duplicate IDs, stale sequences, nested corruption, backup validation and supported legacy records. |

### Evidence index

Verification ran in the disposable workspace outside the application project. Copies of the cited evidence are archived under `docs/evidence/review-2026-12-10` so this report remains readable from the repository.

| Evidence | Artifact |
| --- | --- |
| Final application suite | [107-test output](evidence/review-2026-12-10/fixed-final-tests.txt) |
| Fixed HTTP verification | [Case results](evidence/review-2026-12-10/fixed-api-results.json), [execution output](evidence/review-2026-12-10/fixed-api-output.txt), [runner](evidence/review-2026-12-10/fixed-api-runner.cjs) |
| Native filesystem verification | [Execution results](evidence/review-2026-12-10/fixed-native-store-results.txt) |
| Failing regressions before repairs | [Accounting](evidence/review-2026-12-10/accounting-fixes-before.txt), [authentication/browser](evidence/review-2026-12-10/auth-browser-fix-before.txt), [validation](evidence/review-2026-12-10/validation-before-fix.txt), [storage](evidence/review-2026-12-10/store-schema-before.txt), [reconciliation UI](evidence/review-2026-12-10/reconciliation-ui-fix-before.txt) |
| Original accounting and persistence findings | [Accounting](evidence/review-2026-12-10/remaining-accounting.results.json), [persistence](evidence/review-2026-12-10/remaining-persistence.results.json) |
| Original API and browser reproductions | [API cases](evidence/review-2026-12-10/remaining-api-results.json), [authentication/browser](evidence/review-2026-12-10/remaining-auth-browser.results.txt) |
| Dependency audit | [Audit JSON](evidence/review-2026-12-10/audit.json) |

## Compatibility and data preservation

Valid historical orders without pricing snapshots and numeric-string account balances remain supported. Invalid legacy credit-limit strings retain their visible blocked-credit behavior. Existing monetary discrepancies can still be reported by reconciliation; this work did not rewrite historical transactions.

Database validation now rejects malformed nested records and inconsistent ID sequences. Recovery accepts only a validated backup. If no valid backup exists, the application fails closed and requires operator recovery. It does not silently repair identifiers or discard invalid records.

The original `data/db.json` SHA256 is unchanged:

```text
5EB8A81A552CA87E4D0A1A5C78AE0312AF93E45CB70F490470A761460C141B09
```

The original data directory still contains only `db.json`. The project package lock and database lock remain absent. Verification did not initialize real accounts, install dependencies in the application project, or alter production configuration.

## Reproducing verification

Run the main suite from the application directory:

```powershell
Set-Location 'D:\Shop Ledger\ShopLedger-main'
node --test
```

For HTTP verification, first refresh `.workshop-verification\fixed-runtime` with current application source, excluding real data and accounts. The runner substitutes an in-memory store and uses synthetic credentials. With the existing disposable dependencies available:

```powershell
Set-Location 'D:\Shop Ledger'
$env:NODE_PATH = 'D:\Shop Ledger\.workshop-verification\runtime\node_modules'
node --test .workshop-verification\fixed-api.test.cjs
```

Archived `remaining-*.test.cjs` characterization scripts retain pre-repair assertions and should not be used as acceptance tests for current source.

## Operational limits

The application retains a previous-generation backup, not a transaction history. Restoring it can roll back the latest transaction and its idempotency record; recent activity must be reconciled after recovery. Unknown or incomplete stale locks require offline operator inspection. Historical invoices without saved snapshots retain their limitation notice because missing original line breakdowns cannot be reconstructed reliably.

No hardware power-cut test, deployment penetration test, tax-law review or external workshop submission was performed. Pending-order revenue recognition remains a business-policy choice rather than a confirmed defect. Account setup, permissions and recovery procedures are documented in [security-and-recovery.md](security-and-recovery.md).
