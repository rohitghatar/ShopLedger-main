# ShopLedger project instructions

- Project root is this folder (contains package.json and server.js). Use CommonJS and the existing plain JavaScript style.
- Trace request handlers through domain modules before editing. Keep fixes within the workshop ticket's affected modules.
- Use built-in node:test and node:assert/strict; run `node --test` (or `npm test` once configured).
- Tests must build in-memory fixtures. Never load or change data/db.json from tests.
- Record current behavior first. Prefix suspicious characterization tests with `CURRENT BEHAVIOUR:`; demonstrate failing regressions before fixes, then update assertions to the corrected behavior.
- Preserve checkout pricing and public response/rendering shapes. Invoice figures must follow lib/pricing.js and lib/tax.js conventions, rather than separate business rules.
- Physical stock and wholesale reserved stock are different. Cancelling a committed order restores physical stock exactly once without consuming wholesale reservations.
- Preserve original database bytes and lock file state. Install existing runtime dependencies and exercise write endpoints only in a disposable verification copy outside this project.
- Do not submit forms, publish, or send evidence without the user's explicit direction for that external action.
