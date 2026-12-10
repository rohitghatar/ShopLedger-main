# ShopLedger code walkthrough

This walkthrough records the original baseline reviewed before the repairs. For the current follow-up changes, see [workshop-report.md](workshop-report.md#follow-up-repairs) and [security-and-recovery.md](security-and-recovery.md).

ShopLedger is a single-process Express app serving a plain HTML/CSS/JavaScript POS, order register, Khata ledger, inventory audit and GST reconciliation screen. It stores all state in one JSON file. No dependencies were installed and no server was started for this walkthrough.

## Verified module map

- server.js loads configuration, JSON parsing, static public files, four /api routers, and the printable /orders/:id/invoice endpoint.
- routes/products.js reads store, inventory availability, tax slabs and active coupons.
- routes/orders.js resolves catalog items, validates stock and coupons, computes pricing, charges Khata, deducts stock, constructs an order, appends audit and writes the database. It also lists, fetches and cancels orders.
- routes/customers.js lists customer balances and records settlements through ledger.js.
- routes/reports.js exposes dashboard, invoice reconciliation, catalog-resolved pricing preview and key-protected export.
- lib/pricing.js applies capped coupons before tax, apportions discount per line and uses tax.js for slab selection and CGST/SGST rounding. coupons.js resolves eligibility and normalization.
- lib/orders.js constructs and lists orders; cancellation calls inventory.release and ledger.reverseOrderDebit. dates.js supplies display dates and comparison keys.
- lib/inventory.js computes sellable stock as physical minus wholesale reservations, validates availability, deducts and releases units.
- lib/ledger.js computes customer balances, credit limits, debits, reversals and settlements.
- lib/invoice.js independently calculates figures and renders printable HTML; lib/reports.js compares those figures with stored checkout totals.
- lib/store.js synchronously reads/writes data/db.json and bounds audit history to 100 entries.
- public/js/app.js sends HTTP requests and renders the POS, order register, customer ledger and audit tables.

## Order trace

POS click -> POST /api/orders -> store.read -> resolve product IDs and quantities -> inventory.check -> coupons.validate -> pricing.computeTotals -> optional ledger.chargeOrderToKhata -> inventory.reserve -> orders.add -> store.appendAudit -> store.write -> HTTP 201 -> refresh catalog/dashboard/Khata. Printable invoice reads the saved order and calls invoice.render; reconciliation calls invoice.computeInvoiceFigures for every active order.

## Verified defects and risks

1. Invoice uses fallback 18% for HSN-only lines, applies coupons after tax, and ignores eligibility/caps. Checkout uses HSN slabs and discounts before tax.
2. Order comparison uses DD/MM/YYYY text, which is not chronological across months/years. Settlement addition accepts request strings and concatenates them.
3. Stock check rejects qty equal to sellable stock. Release looks for productId although saved lines use id, and changes reserved rather than restoring physical stock.
4. No real test script or lock file exists initially. Dependency ranges date from the original application; no vulnerability conclusion has been made.
5. Database writes replace the entire file synchronously without transaction/atomic-write protection. Multiple processes or interrupted writes could lose data (risk, not reproduced).
6. Export uses a hard-coded key in a query parameter; write routes have no authentication. Browser rendering inserts database/request-derived text using innerHTML. Security hardening is outside these three repair tickets.
7. Duplicate product lines are checked separately and request quantity/status handling is permissive. Those additional validation paths need a separate scope review.

## Assumptions and boundaries

Checkout pricing is the workshop's expected source of truth; this is an internal consistency repair, not an assessment of current GST law. Existing stored monetary totals are not rewritten. External certificate submission is separate from local repairs.

Original database SHA256: 5EB8A81A552CA87E4D0A1A5C78AE0312AF93E45CB70F490470A761460C141B09. Original package-lock.json: absent.
