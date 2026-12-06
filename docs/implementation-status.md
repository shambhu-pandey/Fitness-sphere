# Fitness Sphere implementation status

Assessed from the repository on 3 December 2026. The working tree already contained extensive uncommitted implementation changes when this milestone began; those changes were preserved.

## Verified source status

## Performance engineering (source changes; runtime benchmarks pending)

- Tenant and authenticated-user resolution run concurrently on protected tenant routes. Development slug lookups use a 30-second bounded LRU cache (500 gyms); platform status changes invalidate the matching entry. Verified custom-domain lookups remain uncached to avoid stale verification/access decisions.
- API logs include a query-free route template, status, elapsed time, and Prisma operation count. Production logs only requests over `SLOW_REQUEST_THRESHOLD_MS` (default 1000 ms), unless `PERFORMANCE_LOGGING=true`; Prisma query events over `SLOW_QUERY_THRESHOLD_MS` (default 500 ms) report duration only, without SQL or parameter logging.
- Authenticated APIs default to `Cache-Control: private, no-store`. Published public gym reads use a 30-second cache varying by `Host` and development tenant header. Website media signing runs concurrently and media endpoints sign only the requested category.
- Platform website directory is server-paginated (50 rows by default, max 100) with server-side search. React route pages are lazy loaded, and identical concurrent GET calls are deduplicated in-flight. React StrictMode remains enabled.
- These are source-level optimizations. No production/database benchmark was run, no provider/cache/CDN was changed, and no speedup is claimed until local authenticated measurements are collected. Existing schema indexes were retained; no EXPLAIN evidence justified a migration.

| Area | Status | Evidence and remaining gap |
| --- | --- | --- |
| React/Vite client and Express API | Implemented | Client routes, API client, Express app, error middleware, and health endpoint exist. |
| PostgreSQL and Prisma | Implemented foundation | Prisma schema and incremental migrations cover gym operations, platform admins, and SaaS billing. The repo still lists Mongoose as a server dependency; remove it only after confirming no archived/import tooling relies on it. |
| Gym authentication and RBAC | Partially implemented | Gym JWT/cookie authentication, staff permissions, and separate platform-admin auth exist. Owner invitation password setup now exists; general password reset remains absent. |
| Tenant isolation | Implemented foundation | Operational routes resolve from an exact verified active `GymDomain.hostname`; the development-only `X-Tenant-Slug` remains available outside production. Unknown and pending domains are rejected. |
| Gym operations | Implemented foundations | Members, staff, plans, memberships, attendance, payments, enquiries, and reports have API/client modules. Individual workflows require continued acceptance and isolation testing before calling them production complete. |
| Member payment processing | Partially implemented | Razorpay order/verification and webhook paths exist. Route/linked-account transfers, settlement reconciliation, and authorized refund workflows are not implemented. |
| SaaS billing | Partially implemented | Separate plans, invoices, captured-payment records, checkout, subscription access checks, trial and grace-period service exist. Platform admins can manage plan settings, view billing history, change plans without charging, and extend trials. Renewal automation and notices remain. |
| Public gym website | Implemented foundation | One shared responsive site uses the verified hostname mapping and returns an explicit public settings/media allowlist, active plans, facilities, trainers and gallery. Public enquiry submission is rate limited and tenant scoped. Member sign-in still depends on the separate member authentication workflow. |
| Platform Super Admin | Implemented foundation | Separate protected session, database-driven overview, paginated gym search/details/status controls, SaaS plan management, subscription history/trial/plan controls, domain registry, and audit history are connected. DNS activation and broader platform settings remain external/future work. |
| Gym application onboarding | Provisioning implemented | Public application form, review states, transactional tenant/owner/trial creation, hashed one-use invitation, and internal reserved-domain mapping are implemented. DNS activation and production email depend on external configuration. |
| Storage | Implemented foundation | Application and tenant gym images use private R2 objects, validated image bytes, scoped keys and short-lived signed reads. |
| DNS, email, deployment | Not verified | Cloudflare credentials and zone configuration are absent. Domain records stay reserved/pending; DNS/HTTPS are not claimed live. SMTP delivery also requires provider configuration. |

## Onboarding and provisioning delivered

- `POST /api/v1/gym-applications` accepts validated gym, owner, address, facilities/trainers, social links, proposed plans, opening hours, and brand colors. The applicant can upload private logo/cover/gallery media using a one-time expiring upload token; provisioning moves approved objects to the tenant's R2 prefix.
- Platform-only APIs list/review applications, provision/retry an approved application, and resend owner invitations. `POST /api/v1/auth/invitations/accept` sets the owner password.
- Provisioning is a Prisma transaction with unique application-to-gym linkage, owner record, seven-day Starter trial, hashed one-use invitation, and reserved primary domain. Failed transactions record a retryable error.
- The platform dashboard shows tenant, owner/invitation, plan/trial, and subdomain status. Without SMTP, only the authenticated platform admin receives a development invitation link. DNS remains reserved and is not claimed active.
- Additive Prisma migrations preserve existing records; no production data was reset or modified.

## Batch 2: media, public website, and hostname resolution

- Owners can manage private logo, cover, gallery, facility, and trainer media through settings-scoped tenant APIs. Website settings support description, brand colors, hours, facility/trainer text, and HTTPS social links.
- Public APIs expose the gym profile/site, active membership plans, signed media, and a rate-limited enquiry form. Enquiry gym and plan IDs are checked against the resolved tenant.
- Production hostname mapping requires an exact `GymDomain` row with `status=active` and `verifiedAt`; pending/reserved mappings remain unavailable. `X-Tenant-Slug` is accepted only outside production.
- `ensureSubdomainRecord` currently returns pending because Cloudflare credentials/zone are not configured. Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ZONE_ID`, then implement/verify provider DNS and HTTPS before marking domains active.
- Batch 1 and Batch 2 migrations were deployed to the configured database in the previous onboarding fix and Prisma reported the schema up to date.

## Batch 3: Platform Super Admin control center

- `/platform-admin` uses the separate platform-admin cookie session; platform tools remain separate from `/admin` gym-owner routes.
- The overview aggregates gym/application/subscription counts, upcoming trials, recent registrations, and audit events. MRR appears only when active subscriptions have paid invoices backed by captured platform payments; gym member payments are excluded.
- Gym management supports pagination, gym/slug/owner-email search, gym and subscription filters, owner/application/subscription/domain details, and activate/suspend/reactivate actions without deleting gym data.
- SaaS plan create/update/enable/disable, subscription history, no-charge plan changes, and bounded trial extensions are available to platform admins. Critical changes and application review/provision/invitation actions are audited.
- Domains are read-only in this control center. Reserved/pending hostnames are not presented as live; Cloudflare DNS and HTTPS verification remain unconfigured.
- The audit migration `20261204120000_add_platform_audit_log` and Batch 7 analytics index migration are applied in the configured database. Prisma reports the database schema up to date.

## Centralized gym website management

- Website operations are centralized under `/platform-admin/websites` and `/platform-admin/websites/:gymId`. The Platform Admin selects a gym, reuses the existing editor and tenant-scoped R2 media services, edits website drafts, manages public plan visibility, previews privately, and publishes. The preview route is `/platform-admin/websites/:gymId/preview`.
- Platform website APIs require the separate platform-admin session and load the gym from the explicit route ID. Draft writes, media keys, plan visibility and publish audit events are scoped to that selected gym.
- Gym Owner navigation no longer exposes website editing. Legacy owner editor URLs redirect to `/admin`; tenant website editing APIs return 403. The owner Settings page shows a public link only after an HTTPS request returns the expected gym slug.
- Public routes require a published timestamp and use only published settings. The one shared React website continues to resolve gym content from the verified hostname; drafts stay private.
- A website is not reported Live based on a reserved/active domain record alone. The owner-facing status probe checks HTTPS and the response gym slug. DNS/provider provisioning and SSL configuration remain external; overview states stay Published or Deployment pending until deployment checks are available.
- Gym owners can create and manage operational membership plans. New plans default public; only Platform Admin can change `MembershipPlan.isPublic`, using the existing model. Hidden plans remain excluded from public listings and public enquiry validation.
- No database changes or migrations were needed for this architecture correction. The Batch 4 migration is reported applied by the project owner; this implementation did not rerun migrations or alter the database.
- Favicon support remains unavailable because the current public-site model and media service do not have a favicon slot.

## Recommended next sequence

1. Keep Prisma migration history and the intended database synchronized before future releases.
2. Run owner profile, draft/publish, tenant isolation, R2 and public-site integration checks against a reachable test database and configured R2 account.
3. Implement verified hostname/domain mapping and tenant-specific public site configuration; configure DNS only after provider access is verified.
4. Finish SaaS lifecycle automation and member payment settlement/refund work.
5. Run cross-tenant, webhook, subscription lifecycle, and deployment checks against configured test database/providers.

## Batch 7: Advanced analytics and business intelligence

- Added tenant-scoped `/api/v1/analytics/*` and separately authenticated `/api/v1/platform/analytics/*` endpoints, with date range validation, query-side aggregation, pagination, CSV exports, and bounded PDF exports.
- Added dedicated Gym Owner and Platform Admin analytics pages with responsive trend charts, distribution charts, date presets, custom dates, applicable plan/payment/subscription filters, report tables, and downloads.
- Gym collections and refunds use member payment records. SaaS revenue and recurring revenue use platform payment and invoice records. The two revenue streams remain separate.
- Peak attendance hour is calculated from server-recorded check-in timestamps in each gym's timezone. Historical MRR, renewal, churn, membership retention, upgrade/downgrade, trainer, and outstanding-fee metrics are omitted or marked unavailable where current records do not support a reliable calculation.
- Added analytics query indexes through additive migration `20261206180000_add_analytics_indexes`. The migration was deployed after a live connection check; Prisma reports all migrations applied. No business records were modified and no data reset was run.

