# Sign-in, permissions and database recovery

The app now requires an account for all shop data, invoices and write operations. There are no default credentials. Accounts live in `data/users.json`, separately from the shop database, and are excluded from Git. Keep that file and its directory accessible only to the operating-system account running ShopLedger.

## First account

From the project directory, run:

```powershell
npm run user -- add admin admin
```

Enter a password of at least 12 characters at both hidden prompts. The password is salted and hashed; it is not stored as plaintext. Then start the app with its runtime dependencies available and visit `http://127.0.0.1:3000/login`.

Additional commands:

```powershell
npm run user -- add counter cashier
npm run user -- set-password admin
npm run user -- disable counter
```

The account command refuses to disable the last active administrator. Password changes, account disabling and role changes invalidate that account's existing sessions. Account management is a local maintenance operation, not a public registration page. If account setup was interrupted and left `data/users.json.lock`, stop account-management processes and inspect the lock before removing it.

## Permissions and sessions

| Action | Administrator | Cashier |
| --- | --- | --- |
| View catalog, orders, invoices, customer balances and reports | Yes | Yes |
| Preview pricing and create orders | Yes | Yes |
| Cancel orders | Yes | No |
| Record Khata settlements | Yes | No |
| Export the shop database | Yes | No |

Sign-in uses an HttpOnly, SameSite=Strict session cookie and a separate CSRF token for writes. Sessions expire after 30 minutes of inactivity or eight hours in total, and are cleared when the server restarts. At most eight active sessions per account are retained. Sign-in failures are limited by both source address and target account over a 15-minute window; a successful sign-in does not erase earlier failed attempts. Export uses the authenticated administrator session; the old URL key no longer grants access.

Logout is synchronized across open app and invoice tabs using BroadcastChannel and storage events. Notifications contain no account names or session secrets. Loaded shop data and pending form state are cleared when the session ends, and late responses from the old identity cannot restore it. Returning to a tab or restoring a history entry hides its contents until the server revalidates the session. Account switching reloads the current permissions and data. If both browser notification mechanisms are disabled, revalidation on focus/history restoration still prevents stale data from being displayed when that tab is revisited.

Password derivation uses Node's scrypt with a unique random salt and parameters N=32768, r=8, p=3, one of the configurations listed in the [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

The server binds to `127.0.0.1` by default. For remote deployment, use HTTPS. Only enable `SHOPLEDGER_TRUST_PROXY=1` when an HTTPS reverse proxy runs on loopback; configure its forwarded client IP and protocol correctly, and set `SHOPLEDGER_PUBLIC_ORIGIN` to the complete public HTTPS origin. `HOST` controls the listen address. Do not expose the local HTTP service directly. `SHOPLEDGER_USERS_FILE` can select another protected accounts file.

The free Render demonstration has a separate [deployment configuration](public-deployment.md). It uses explicit Render ingress mode and a disposable `SHOPLEDGER_DATA_DIR`; the bundled database and local accounts are not overwritten. This demo can lose activity on spin-down, restart or redeploy. Keep real business records in a persistent installation.

## Credit limits

The customer ledger and Khata checkout use the same normalized credit limit. A missing or null limit uses the existing ₹5,000 default. Numeric zero and string `"0"` both mean no positive outstanding credit balance; existing prepaid funds can still be used up to that boundary. Valid numeric strings are accepted and limits are rounded to two decimal places. Negative, blank, non-numeric, non-finite or excessively large settings display as “Invalid limit” and block new credit billing until corrected. Cash and UPI orders are unaffected by the credit limit. Existing account records are not rewritten by this normalization.

## Safe rendering

API inputs are checked before saving: supplied customer IDs must resolve to registered accounts on every payment channel; coupon/search/category fields must be text. Settlement channels are cash, UPI and NEFT, with text notes of at most 1,000 characters. Settlement amounts and resulting account balances must fit safe integer paise. Invalid requests leave stored data unchanged.

Catalog text, customer names, order fields and settlement notes are escaped in HTML templates. Error messages use text content. Buttons use event listeners and data attributes instead of inline JavaScript. Printable invoices escape their identifiers and text as well. A Content Security Policy permits scripts only from the app itself and blocks inline scripts, embedded objects and framing.

## Protected database saves

The shop database path remains `data/db.json`. A write:

1. Acquires an exclusive `data/db.json.lock`.
2. Checks that the snapshot being saved still matches the file that was read.
3. Flushes and atomically replaces `data/db.json.bak` with the previous valid database.
4. Writes and flushes a unique temporary file, then atomically replaces `data/db.json`.
5. Releases its own lock.

Competing or stale writes return a 409 error instead of overwriting another process's work. Retry the unchanged checkout or settlement with the same request ID. Direct `store.write` calls must use an object returned by that store's `read`; importing a detached JSON copy as a write is deliberately rejected.

Primary files, backups and proposed saves are validated for nested record shapes and critical monetary fields. Record IDs must be unique within each collection; order and settlement sequence counters must exceed existing IDs. Semantically malformed records are rejected before they can replace a functional backup. Missing historical pricing snapshots remain supported; validation does not silently renumber or repair historical records.

The backup is the previous valid state, not a complete history. Keep separate regular backups of `data/db.json` and the protected accounts file. Filesystem and storage hardware still determine power-loss durability; directory flushing is attempted where the OS supports it.

If the primary database is missing or invalid, ShopLedger restores a validated `.bak` under the same exclusive lock. Damaged bytes are preserved in a `db.json.corrupt-*` file, and a recovery warning is logged. Reconcile recent activity after recovery because the backup can predate the latest transaction. If neither file is valid, the app fails closed and leaves the evidence unchanged.

## Recovery command

Stop every ShopLedger server before maintenance, then run:

```powershell
npm run recover
```

If a crashed writer left a lock:

```powershell
npm run recover -- --clear-stale-lock
```

This refuses to remove a lock whose process may still be running. An unknown or incomplete lock requires manual inspection with all servers stopped; ordinary requests never break such locks automatically. Do not run multiple recovery commands concurrently. If no validated backup is available, restore a separately verified backup before restarting.

## Verification boundaries

Automated tests use in-memory fixtures and a memory filesystem. Native filesystem, competing-process and HTTP checks run only in disposable verification copies outside this project. The repair process did not rewrite historical shop data, initialize a real account, install dependencies in this project or create a package lock. Historical invoices without a saved pricing snapshot still carry their existing warning; their original per-line breakdown cannot be reconstructed from missing data.
