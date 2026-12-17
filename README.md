# LendLoop

**Borrow what you need. Lend what you don't.**

LendLoop is a neighborhood tool-lending board built with **Next.js (App Router)**, **TypeScript**, **Clerk**, **Convex**, and self-hosted **n8n** workflows.

---

## Architecture Overview

```text
Browser (Next.js App Router + Tailwind CSS)
  ├── Public "/" ───────────────────▶ Convex `tools.listPublicAvailable`
  │                                   (returns ONLY { _id, name, category })
  └── Authenticated "/dashboard" ───▶ Clerk JWT ──▶ Convex Queries & Mutations
                                                    (server-enforced RBAC + ownership)
                                                           │        ▲
                          Signed HMAC-SHA256 POST webhook  │        │ Signed HMAC-SHA256 GET/POST
                          (request/status events)          ▼        │ (overdue fetch + idempotent write-back)
                                                   Self-Hosted n8n (Docker)
                                                    ├── 01-request-notification.json
                                                    ├── 02-overdue-reminders.json
                                                    └── 03-error-workflow.json
```

### Core Modules
- **Frontend (`src/`)**:
  - Public board (`/`): Displays brand, tagline, `"Sign in to lend or borrow"` CTA via Clerk, and a privacy-minimized read-only list of available tools (name + category only).
  - Authenticated dashboard (`/dashboard`, guarded by `src/middleware.ts`): Category-filtered **All Tools** catalog, **My Listings** (create/edit/delete), **My Requests**, **Incoming Requests** (approve/decline/mark returned), **Admin** panel (moderate listings, view all loans, toggle Trusted Lender), and **recent automation activity** per loan.
- **Backend (`convex/`)**:
  - `schema.ts`: `users`, `tools`, `loans`, and `automationEvents` (indexed by `idempotencyKey`).
  - `lib/auth.ts`: Server-side identity resolution (`requireCurrentUser`, `requireAdmin`) and bootstrap admin assignment via `ADMIN_EMAILS`.
  - `lib/hmac.ts`: Web Crypto HMAC-SHA256 signing, constant-time hex comparison, and 5-minute timestamp replay protection.
  - `tools.ts` & `loans.ts`: Server-enforced RBAC, ownership checks, date-range validation, overlap prevention on approved loans, and idempotent automation event logging.
  - `n8n.ts` & `http.ts`: Bidirectional HMAC-signed Convex ↔ n8n HTTP integration.
- **Automation (`n8n/`)**:
  - `docker-compose.yml`: Self-hosted n8n configured strictly through environment variables.
  - `workflows/01-request-notification.json`: Verifies HMAC + timestamp skew, formats minimal-field notification, retries up to 3×.
  - `workflows/02-overdue-reminders.json`: Daily 09:00 UTC schedule → signs `GET /api/n8n/overdue-loans` → sends borrower reminder → signs idempotent `POST /api/n8n/reminder-callback`.
  - `workflows/03-error-workflow.json`: Error Trigger workflow that sanitizes failure metadata and posts to `ERROR_ALERT_WEBHOOK_URL` so failures are never silent.

---

## Security & Data-Minimization Decisions

1. **Data Minimization at Query Boundaries**:
   - `tools.listPublicAvailable` projects **only** `{ _id, name, category }`. No owner IDs, names, emails, or descriptions leave Convex on unauthenticated calls.
   - `loans.getMinimalLoanForWebhook` sends only the single recipient required for a given transition (owner on `request_created` / `loan_returned`; borrower on `request_approved` / `request_declined`).
   - `GET /api/n8n/overdue-loans` returns only `{ loanId, toolName, dueDate, borrowerFirstName, borrowerEmail, idempotencyKey }`—never full user documents or owner contact info.
2. **Server-Side RBAC (Never UI-Only)**:
   - Every protected Convex query/mutation verifies the Clerk JWT via `ctx.auth.getUserIdentity()` and resolves the caller's record in `users`.
   - `user` role can mutate only their own listings (`tool.ownerId === user._id`) and act only on loans where they are the relevant owner/borrower.
   - `admin` role is bootstrapped exclusively from the server-side `ADMIN_EMAILS` env var (never writable from client mutations) and enforced via `requireAdmin(ctx)` on listing removal, platform-wide loan visibility, and Trusted Lender toggles.
3. **Bidirectional Signed Webhooks & Replay Protection**:
   - Both directions sign `${unixTimestamp}.${rawPayload}` with `HMAC-SHA256` using `N8N_SHARED_SECRET` / `LENDLOOP_WEBHOOK_SECRET` and send `X-LendLoop-Timestamp` + `X-LendLoop-Signature`.
   - Receivers reject timestamps outside a ±300-second window and verify digests with constant-time comparison.
4. **Idempotent Write-Backs & Visible Failure Handling**:
   - `automationEvents` enforces deduplication via `by_idempotency_key` (e.g., `overdue:<loanId>:YYYY-MM-DD`). Retried n8n callbacks return `{ ok: true, deduplicated: true }` without creating duplicate records or reminders.
   - All outbound HTTP nodes enable retries (`maxTries: 3`), and both business workflows route unhandled errors to `03-error-workflow.json`, which strips secrets/PII before alerting.
5. **Secrets Management**:
   - Zero secrets are stored in code or exported workflow JSONs; n8n reads all credentials/URLs from `n8n/.env` (excluded in `.gitignore`).

---

## Local Setup

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Clerk & Convex
1. Copy `.env.example` to `.env.local` and fill in your Clerk and Convex keys:
   ```bash
   cp .env.example .env.local
   ```
2. In Clerk, create a JWT template named **`convex`** and set `CLERK_JWT_ISSUER_DOMAIN` in both `.env.local` and Convex environment variables.
3. Start Convex locally (this also refreshes `convex/_generated/*` against your deployment):
   ```bash
   npx convex dev
   ```
4. Set Convex server secrets (never put these in `NEXT_PUBLIC_*`):
   ```bash
   npx convex env set CLERK_JWT_ISSUER_DOMAIN "https://your-clerk-instance.clerk.accounts.dev"
   npx convex env set N8N_SHARED_SECRET "$(openssl rand -hex 32)"
   npx convex env set N8N_REQUEST_WEBHOOK_URL "http://localhost:5678/webhook/lendloop-request-events"
   npx convex env set ADMIN_EMAILS "admin@example.com"
   ```

### 3. Start Self-Hosted n8n (Docker)
```bash
cp .env.example n8n/.env
# Edit n8n/.env so LENDLOOP_WEBHOOK_SECRET matches Convex's N8N_SHARED_SECRET
# and CONVEX_SITE_URL points to your *.convex.site HTTP Actions URL.
docker compose -f n8n/docker-compose.yml up -d
```
Then open `http://localhost:5678`, import the three JSON files from `n8n/workflows/`, assign `LendLoop — 03 Error Handler` as the Error Workflow in workflows `01` and `02`, and activate them.

### 4. Run Next.js & Verify
```bash
npm run dev
# Typecheck, unit tests, and production build:
npm run typecheck
npm test
npm run build
```

---

## What I Would Change for Production

1. **Key Rotation & Secret Management**: Store HMAC secrets and n8n encryption keys in AWS Secrets Manager / KMS with dual-key verification (`current` + `previous` secret) so secrets rotate with zero downtime.
2. **Transactional Outbox & Dead-Letter Queue**: Replace fire-and-forget `ctx.scheduler.runAfter(0, ...)` webhook dispatch with a durable outbox table + exponential backoff worker and alerting when events exceed max delivery attempts.
3. **Structured Observability & Audit Logging**: Ship structured JSON logs with correlation IDs (`requestId`, `loanId`, `idempotencyKey`)—explicitly redacting emails/PII—to Datadog or Sentry, and persist an immutable audit log for all admin moderation actions (listing removals, Trusted Lender changes).
4. **Network Isolation & Rate Limiting**: Front n8n behind a private VPC / TLS reverse proxy with IP allowlisting or mTLS, add per-user rate limiting on borrow requests and tool creation, and enforce strict CSP/HSTS headers in Next.js middleware.
5. **Automated Integration & Security Tests**: Add end-to-end tests against a staging Convex backend verifying RBAC denial paths (non-owner edit/approve, non-admin moderation), expired/tampered HMAC rejection, and duplicate callback idempotency.
