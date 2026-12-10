# Public demo deployment

**Prepared:** 10 December 2026 (Asia/Calcutta).

**Target:** One free Render web service using `render.yaml`.

**Status:** Source configuration and local verification complete. Render account connection, service creation and live HTTPS verification remain pending. No public app URL is claimed yet.

## Deployment model

The selected setup is an explicitly disposable demo. Render terminates HTTPS and forwards requests to a single Node process. Sample shop data is initialized in `/tmp/shopledger-demo`, separate from the bundled seed. Authentication, CSRF, role checks and database validation remain active.

Render's free services lose local changes on restart, redeploy or idle spin-down. They spin down after 15 minutes without traffic and can take about a minute to wake. Free-instance hours and other account usage limits also apply. This setup does not provide durable business storage. [Render documentation](https://render.com/docs/free)

The Blueprint requests the free plan, one instance, no disk and no paid database. Automatic deployments are off; a source push alone does not replace the running demo.

## Launch

1. Connect the Render integration to allow deployment from this workspace, or open [Deploy to Render](https://render.com/deploy?repo=https://github.com/rohitghatar/ShopLedger-main) in your Render account.
2. Select the public `rohitghatar/ShopLedger-main` repository and its Blueprint. Confirm the service uses the **Free** compute plan.
3. Enter `SHOPLEDGER_ADMIN_PASSWORD` as a private environment value, with at least 12 characters. The initial username is `demo-admin`. Do not put the password in Git, the evidence pack or the challenge form.
4. Deploy and wait for a successful build and health check. Render provides the service's actual `https://...onrender.com` URL. Use that assigned URL rather than assuming the requested service name is available.
5. Sign in, create a sample bill, inspect its invoice and verify the hosted checks below before entering the URL in the submission form. Reviewers will also need an appropriate account to use the app; the public login page does not grant anonymous access to shop data.

Free services do not provide an interactive shell, so the hosted startup creates the initial account from the private environment value. The existing local interactive account command remains available for local installations. [Render free-service limitations](https://render.com/docs/free)

## Configuration

| Variable | Blueprint value or source | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `production` | Production runtime behavior. |
| `NODE_VERSION` | `24` | Stay on the verified Node major version. |
| `HOST` | `0.0.0.0` | Accept Render's ingress connection. |
| `PORT` | Supplied by Render | Provider-assigned listening port. |
| `SHOPLEDGER_HOSTED_DEMO` | `1` | Enable hosted initialization and the demo notice. |
| `SHOPLEDGER_DATA_DIR` | `/tmp/shopledger-demo` | Isolate mutable database/accounts from source files. |
| `SHOPLEDGER_TRUST_PROXY` | `render` | Trust the immediate Render ingress hop for HTTPS and client-address handling. |
| `SHOPLEDGER_ADMIN_USERNAME` | `demo-admin` | Initial administrator name. |
| `SHOPLEDGER_ADMIN_PASSWORD` | Private value entered at deployment | Initial password; stored only as a salted hash in the demo account file. |
| `RENDER`, `RENDER_EXTERNAL_URL` | Supplied by Render | Confirm provider mode and derive the actual allowed HTTPS origin. |
| `SHOPLEDGER_PUBLIC_ORIGIN` | Optional override | Set a complete HTTPS origin if deploying under a custom domain. |

Render requires binding to `0.0.0.0` and provides the public URL environment values. [Web-service configuration](https://render.com/docs/web-services), [environment variables](https://render.com/docs/environment-variables)

Render proxy mode is rejected outside a declared Render environment or without a valid HTTPS origin. This configuration assumes Render is the only route to the application port. Do not reuse it on a server whose port is directly reachable by untrusted clients; configure the actual trusted reverse proxy for that environment. [Express proxy guidance](https://expressjs.com/guide/behind-proxies/)

## Startup and reset behavior

`npm run start:hosted` validates the configuration, creates the separate demo directory and initializes missing data/account files. Seed records use the same nested validation as ordinary database loads. Initial accounts use the existing scrypt password derivation. Temporary files are flushed and linked into place without overwriting another startup's destination.

Existing valid demo files are preserved when the process restarts with the same directory. Existing malformed files stop hosted startup; the initializer does not erase or reseed corrupt data. Ordinary database recovery behavior is documented separately. When Render discards the ephemeral directory, the next instance creates a fresh demo from the bundled sample records and the configured account secret.

Changing the bootstrap password environment value does not overwrite an existing account file. A newly provisioned ephemeral instance uses the new value. Sessions are held in memory and end whenever the process restarts.

`GET /healthz` returns only `{ "ok": true }` for liveness. It does not validate database readiness on every request. `GET /api/deployment` exposes only the demo flag. Shop data remains behind sign-in.

## Verification completed locally

| Check | Result |
| --- | --- |
| Main suite | 114 tests passed, zero failures; includes seven new hosting tests. |
| Hosted HTTP simulation | 11 checks passed: HTTPS cookies, origin/host restrictions, anonymous denial, CSRF, metadata, notice assets, billing and invoice rendering. |
| Native process boot/restart | Initial account/data creation passed; passwords are hashed; checkout persisted; existing account/data files survived a process restart; the old session was rejected; retry did not duplicate the order. |
| Blueprint inspection | YAML parses; free plan, one instance, no disk, private password prompt and explicit deployments verified. Provider-side validation awaits a connected Render account. |
| Preservation | Original database SHA256 remains `5EB8A81A552CA87E4D0A1A5C78AE0312AF93E45CB70F490470A761460C141B09`. |

Verification used synthetic fixtures. The HTTP and native-process runners operated in a disposable source copy outside the application project. Native process checks ran on Windows; Render's Linux environment and real proxy behavior still require live verification.

Evidence: [unit-suite output](evidence/hosting-preparation/full-tests.txt), [HTTP results](evidence/hosting-preparation/http-results.json), [native process results](evidence/hosting-preparation/process-results.json), [hosting regression tests](../test/hosting.test.js).

## Live verification still required

After deployment, verify the assigned HTTPS URL, sign-in, Secure cookie, CSRF rejection, sample checkout/invoice, logout, and the visible reset notice. Confirm the actual proxy behavior supports these requests and that health checks succeed. Record the live URL and deployment identifier here only after observing a successful deployment. No form submission is part of deployment preparation.
