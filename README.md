# ShopLedger

Billing, inventory, GST invoices and Khata account management for a retail/wholesale shop. The repository includes demonstration records, confirmed by the project owner to be sample data.

## Public demo deployment

[Deploy the free demo to Render](https://render.com/deploy?repo=https://github.com/rohitghatar/ShopLedger-main)

The repository includes a [Render Blueprint](render.yaml) for one free Node.js web service. During deployment, provide a private `SHOPLEDGER_ADMIN_PASSWORD` of at least 12 characters. Sign in as `demo-admin` with that password once Render reports the service live. No password is included in the repository.

**This is a shared, disposable demonstration.** Orders, payments and other changes can disappear after an idle spin-down, restart or redeploy. The app shows a reminder on the sign-in and billing screens. Use sample information only. Render may take about a minute to wake the free service after inactivity. See [Render's free-service limits](https://render.com/docs/free).

Deployment preparation is complete; a live deployment URL has not yet been provisioned or verified. Use the actual HTTPS URL assigned by Render after deployment for the challenge submission.

See [deployment instructions and verification](docs/public-deployment.md) for the hosting configuration, account setup and launch checks.

## Run locally

Use Node.js 24 and npm. From the project directory:

```powershell
npm install
npm test
npm run user -- add admin admin
npm start
```

The account command prompts for a password without echoing it. Open `http://127.0.0.1:3000/login` and sign in with the account you created. Local startup does not enable the hosted demo or initialize accounts automatically.

## Features

- Administrator and cashier permissions, session expiry and CSRF protection.
- Server-owned pricing, stock checks, coupon discounts and GST invoices.
- Customer credit limits, Khata settlements and safe checkout/payment retries.
- Date-filtered order history, cancellation and invoice reconciliation.
- Validated atomic JSON saves, previous-generation backups and recovery commands.

The JSON store and in-memory sessions are intended for a single application process. Use a persistent data directory for a lasting installation; the free hosted demo intentionally uses disposable storage.

## Verification and documentation

The current suite passes **114 tests**. Run `node --test` or `npm test`; automated fixtures never use the original shop database. Disposable HTTP and process checks cover the hosted startup separately.

- [Engineering review and remediation report](docs/remaining-checks-report.md)
- [Public deployment preparation](docs/public-deployment.md)
- [Account management, permissions and recovery](docs/security-and-recovery.md)
- [Architecture and code walkthrough](docs/code-walkthrough.md)

License: ISC, as declared in `package.json`.
