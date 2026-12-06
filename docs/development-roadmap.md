# Fitness Sphere SaaS Development Roadmap

**Architecture:** Multi-tenant modular monolith
**Current stack:** React + Vite + Bootstrap, Express, PostgreSQL + Prisma, JWT, R2, Razorpay

The repository contains substantial implemented foundations. Roadmap status below reflects source inspection, not a claim of production readiness; see [implementation status](implementation-status.md) for verified areas and gaps.

## Phase 1 — Foundation and existing operations — In progress

- Preserve the existing PostgreSQL/Prisma implementation and user data.
- Finish authorization and cross-tenant checks for every tenant-owned operation.
- Remove obsolete MongoDB/Mongoose runtime dependencies after verifying archive tooling.
- Verify the implemented member, staff, plans, memberships, attendance, payment, enquiry, reports, and SaaS billing workflows.

## Phase 2 — Platform Super Admin — Control center implemented

- Separate platform authentication, database-driven overview, gym search/details/status controls, SaaS plan management, subscription history, trial adjustments, domain registry, and audit history are implemented.
- Platform APIs use dedicated platform-admin authorization; gym owner routes remain separate.
- Apply the additive audit-log migration before using audit-backed endpoints. DNS activation, platform settings, and automated SaaS billing remain future work.

## Phase 3 — Gym applications and provisioning — Provisioning implemented

- Public gym application form, validated API, database record, and platform review states are implemented.
- Intake includes facilities, trainers, hours, social links, brand colors, plan proposals, and private application media uploads.
- Approved applications provision idempotently: gym, owner account, one-use invitation, SaaS plan/trial, settings, and unique internal domain mapping.
- Provisioning uses a transaction and records retryable failures; important provisioning and application review actions are audited.

## Phase 4 — Tenant and domain provisioning — In progress

- Keep backend-derived tenant context and per-query gym scoping mandatory.
- Add reserved-slug handling, domain mapping, custom-domain verification, and activation/suspension behavior.
- Integrate Cloudflare only after environment configuration and domain ownership are confirmed; database slugs alone do not create DNS records.

## Phase 5 — Dynamic public gym website — Public content foundations implemented

- Reuse one website application for all gyms.
- Load published branding, owner-managed content, facilities, trainers, visible plans, and contact details from the resolved tenant.
- Add safe public enquiries and member login; suspended or unverified hostnames must not disclose tenant content.
- DNS/HTTPS activation remains dependent on verified provider configuration.

## Phase 6 — Gym owner and member experiences — Owner website management implemented

- Preserve current operations pages and resolve gym identity/branding dynamically. Owners can edit gym profile, branding, facilities, trainer profiles and gallery through tenant-scoped draft APIs.
- Owners explicitly publish changes; the public site continues reading the last published version. Plan visibility uses the existing gym membership-plan model.
- Owner invitations and password setup are implemented. Continue member history/receipts/attendance and staff permission review.
- Keep restricted SaaS billing access available for suspended gyms.

## Phase 7 — Billing and payments — Partially implemented

- Keep SaaS subscriptions and gym member payments in separate records and checkout flows.
- Complete trial/renewal/grace automation, invoices, notices, suspension, and reactivation.
- Keep Razorpay Route and linked-account transfers configurable until eligibility is confirmed; add idempotent transfer/webhook handling and reconciliation only with approved credentials.

## Phase 8 — Production readiness

- Verify tenant isolation, invitation security, payment signatures/webhooks, subscription transitions, domain resolution, and file authorization.
- Configure backups, monitoring, HTTPS, rate limits, email, DNS, and provider credentials.
- Deploy and onboard the BMW Gym pilot only after end-to-end checks pass.

## Performance optimization â€” initial implementation complete, measurement pending

- Protected tenant routes resolve the gym and current JWT user in parallel; development tenant lookups are bounded and short lived. Recheck invalidation when new gym status writers are added.
- Request logs expose safe route templates, status, duration, and Prisma operation counts. Configure `SLOW_REQUEST_THRESHOLD_MS` and `SLOW_QUERY_THRESHOLD_MS`; production is slow-only unless `PERFORMANCE_LOGGING=true`.
- Private API responses are not cached. Published public gym API responses have a 30-second tenant-varying cache. Public media URL signing runs concurrently and category endpoints sign only requested assets.
- Platform website inventory is paginated and searchable on the server. Route-level React chunks and concurrent GET de-duplication are enabled while StrictMode stays on.
- No index migration was added without query plans and production-safe measurement. Establish local authenticated baseline/after p50 and p95, payload sizes, and query counts before tuning target thresholds or claiming a speedup. Do not benchmark production with load.

## Definition of done

A feature is complete when its database changes are additive and safe, API and client flows are connected, authorization and validation are enforced, automated checks pass, and documentation reflects the actual implementation. External services must not be represented as active until their credentials and eligibility are verified.
