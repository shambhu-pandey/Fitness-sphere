# Fitness Sphere production operations

## Current deployment state

This repository now contains the Render Blueprint, Cloudflare Worker, protected deployment workflow, backup workflow, and operational runbook. They are configuration artifacts only: no Render service was created or deployed, no Supabase migration was applied, no Cloudflare zone/Worker was changed, and no production credentials were available to this repository session.

Use one Render Node web service for the Vite static build and Express API. The browser uses the relative `/api/v1` URL so secure auth cookies stay same-site for the platform and gym hostnames. Development continues to use Vite's `/api` proxy.

## Required platform configuration

### Supabase and Prisma

- `DATABASE_URL`: Supabase transaction-pooler URL for the Express runtime, with `sslmode=require` and a connection limit appropriate for the Render instance count.
- `DIRECT_URL`: direct Supabase PostgreSQL connection or Supavisor session pooler on port 5432 for Prisma validation and migrations, with `sslmode=require`.
- Keep runtime and migration URLs separate. Do not use the transaction pooler on port 6543 for Prisma migrations.
- The new domain-verification migration only adds nullable columns and a unique index. It does not update or delete business rows.
- Configure the GitHub `production` environment with required reviewers. The workflow runs `prisma migrate deploy`, confirms status with `prisma migrate status`, then asks Render to deploy the verified commit. Keep Render auto deploy disabled.
- Apply only forward, reviewed migrations. Use expand/contract changes for future schema removals or renames.

### Render

Import `render.yaml` as a Blueprint and supply the `sync: false` environment variables in Render. The build installs each package, builds `client/dist`, and generates Prisma Client. The Express process serves the built SPA and API from one origin. Render checks `/api/v1/health/ready` before routing traffic. Deploys are manual through the protected GitHub workflow.

Set the GitHub repository variables `RENDER_SERVICE_ID` and `RENDER_SERVICE_BRANCH`, and repository secret `PRODUCTION_HEALTH_URL` (ending in `/api/v1/health/ready`). Set production environment secrets `RENDER_API_KEY`, `DATABASE_URL`, and `DIRECT_URL`. Configure a required reviewer on the `production` environment. Never put any secret in repository variables, Vite-prefixed variables, or source files.

The Render `starter` plan is explicitly selected for a persistent production web process. Blueprint import is not deployment approval and may incur hosting charges if applied.

### Cloudflare hostnames and edge routing

The Worker in `cloudflare/worker.js` forwards HTTP requests to the HTTPS Render origin. It removes any caller-supplied edge headers and adds the original request hostname plus a shared `EDGE_ROUTER_TOKEN`. Set `RENDER_ORIGIN` on the Worker and `EDGE_ROUTER_TOKEN` as a Worker secret and a Render secret; use a random value of at least 32 characters. The application trusts the forwarded hostname only when this token matches. Direct requests still use their actual HTTP Host and must match an active, verified database mapping.

For platform gym subdomains, configure the Cloudflare zone for `BASE_DOMAIN`, a proxied wildcard DNS record to the Cloudflare for SaaS target, and a Worker route that catches the platform and custom-hostname traffic. Provide the Worker as the Cloudflare for SaaS fallback origin. Confirm the fallback origin and TLS certificate are active before verifying a gym hostname.

For customer domains, enable Cloudflare for SaaS and create a CNAME target in the provider zone. Set `CLOUDFLARE_SAAS_TARGET` to that exact target. The platform admin website workspace registers a customer hostname with Cloudflare and returns the CNAME record to give the domain owner. The hostname remains pending until Cloudflare reports both hostname and SSL status active, DNS resolves publicly, HTTPS responds, and the response contains the selected gym slug. An incomplete or wrong-tenant check does not activate the record.

Create a Cloudflare API token scoped to the SaaS zone with SSL and Certificates Read and Write access. The application does not need account-wide DNS edit access. Set `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ZONE_ID`, and `CLOUDFLARE_SAAS_TARGET` together. DNS changes, Worker deployment, fallback-origin setup, and zone ownership remain manual until an operator configures the real Cloudflare account.

DNS or SSL failures leave domains pending. Wrong tenant content marks a domain failed. Re-run verification after correcting DNS, Worker routing, or certificates. Verification errors and timestamps appear in platform domain operations and audit logs.

### Cloudflare R2

Set all five server variables together: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and `R2_ENDPOINT`. `R2_ENDPOINT` must be the HTTPS S3 endpoint for the same account. Use a private bucket and a bucket-scoped key with only required object read/write permissions. Existing uploads validate file size and inspected content, use tenant-prefixed object keys, and issue short-lived signed download URLs; do not expose the R2 endpoint as a public asset host.

`server/src/scripts/testR2Integration.js` performs a temporary upload through a real gym owner account and removes its test object. Run it only after reviewing its requirements and supplying a connected test/production R2 bucket plus database and API credentials. It was not run without those credentials.

## Backups and recovery

The scheduled GitHub workflow creates a PostgreSQL custom-format dump, checks its archive listing, encrypts it to the configured age recipient, and uploads only the encrypted artifact to a private R2 bucket. It stays disabled until the repository variable `DATABASE_BACKUP_ENABLED=true` is set. Configure:

- GitHub secret `SUPABASE_BACKUP_DATABASE_URL` using a dedicated database account with the required read access.
- GitHub variable `BACKUP_AGE_RECIPIENT` with the public age recipient; keep the matching private key offline or in a managed secrets vault separate from GitHub.
- GitHub variables `R2_BACKUP_ENDPOINT` and `R2_BACKUP_BUCKET`.
- GitHub secrets `R2_BACKUP_ACCESS_KEY_ID` and `R2_BACKUP_SECRET_ACCESS_KEY`, scoped to write only to the backup bucket.
- A Cloudflare R2 lifecycle rule for the backup prefix, for example 35 days, after confirming the required retention policy.

Enable Supabase-managed backups/PITR for the production project and confirm the retention window in the Supabase dashboard. Run a restore drill to a separate Supabase project at least quarterly: decrypt an archived dump using the offline key, restore with `pg_restore`, run Prisma validation and application smoke checks, and record duration and row-count checks. Do not restore over the live database as a test.

If a deploy fails after a schema migration, Render can redeploy the prior application version, but that does not reverse the database migration. Prefer a forward fix. For database corruption or an unrecoverable migration, restore the Supabase backup/PITR into a separate project, verify it, then deliberately repoint `DATABASE_URL` and `DIRECT_URL` after review. Never use `migrate reset` or destructive rollback SQL in production.

The backup workflow will not create usable backups until the listed GitHub and R2 settings are configured. The restore drill and R2 lifecycle rule are operator tasks.

## Monitoring and incident checks

- Render health checks use `/api/v1/health/ready`, which checks PostgreSQL with `SELECT 1`, identifies the deployed commit, and reports only boolean readiness for optional R2, Cloudflare, email, and Razorpay integrations. `/api/v1/health/live` is the process liveness check.
- The scheduled uptime workflow checks readiness every 15 minutes after setting `PRODUCTION_UPTIME_ENABLED=true` and `PRODUCTION_HEALTH_URL`. Configure GitHub Actions failure notifications for the operators on call.
- Render logs include request IDs, route templates, status, latency, query count, slow query duration, and sanitized error codes; they do not log request bodies or credentials. Use the request ID to correlate a 5xx with the Render log.
- Failed payment and email delivery records remain visible in platform operations. Review gateway webhook delivery and the platform email delivery queue during incidents. Background jobs currently run in the web process; keep the Render service at one instance unless the jobs are moved to a single worker/lock-backed scheduler.
- Add Render notifications for deploy failures, service health, and instance events. Cloudflare and Supabase alert policies are not provisioned by this repository.

## Production environment variable names

Backend variables: `NODE_ENV`, `PORT`, `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `DOMAIN_VERIFICATION_SECRET`, `BASE_DOMAIN`, `CLIENT_URL`, `CLIENT_URLS`, `EDGE_ROUTER_TOKEN`, `RENDER_ORIGIN`, `PRISMA_CONNECTION_LIMIT`, `PRISMA_READ_RETRIES`, `SLOW_QUERY_THRESHOLD_MS`, `SLOW_REQUEST_THRESHOLD_MS`, `PERFORMANCE_LOGGING`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_ENDPOINT`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_SAAS_TARGET`, `EMAIL_PROVIDER`, `RESEND_API_KEY`, `MAIL_FROM`, `EMAIL_QUEUE_ENCRYPTION_KEY`, SMTP variables when using SMTP, and `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PLATFORM_FEE_PERCENT`.

Frontend variable: `VITE_API_BASE_URL` is optional. Leave unset for same-origin production. If set, it must be an HTTPS API base URL and its origin must be explicitly allowed by `CLIENT_URLS`; never put server secrets in `VITE_*` variables.

GitHub repository variables: `RENDER_SERVICE_ID`, `RENDER_SERVICE_BRANCH`, `PRODUCTION_UPTIME_ENABLED`, `DATABASE_BACKUP_ENABLED`, `BACKUP_AGE_RECIPIENT`, `R2_BACKUP_ENDPOINT`, `R2_BACKUP_BUCKET`. GitHub repository secrets: `PRODUCTION_HEALTH_URL`, `SUPABASE_BACKUP_DATABASE_URL`, `R2_BACKUP_ACCESS_KEY_ID`, `R2_BACKUP_SECRET_ACCESS_KEY`. GitHub `production` environment secrets: `RENDER_API_KEY`, `DATABASE_URL`, `DIRECT_URL`.

## Operator runbook

1. Configure Supabase pooling/direct URLs and backup/PITR retention.
2. Import the Render Blueprint, supply production secrets, and keep auto deploy off.
3. Deploy the Cloudflare Worker, configure its HTTPS Render origin and shared edge token, then configure SaaS fallback origin, wildcard routing, custom hostname target, and certificates.
4. Configure GitHub production environment reviewers, Render service variables, protected deployment branch, backup secrets/variables, and uptime flag.
5. Run verification workflows. Confirm migration status before deploy, then wait for Render `live` and the matching commit with database-ready status.
6. Configure a test gym hostname and custom domain, complete their DNS steps, and use the platform Verify action. Confirm that only the expected gym slug is served over HTTPS.
7. Run an R2 temporary upload/download/delete integration check, and conduct an encrypted backup/restore drill before public launch.
