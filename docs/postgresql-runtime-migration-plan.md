# PostgreSQL Runtime Migration Plan

**Status:** Prisma runtime implementation is in place and passed read-only Supabase and local HTTP smoke checks. Production traffic has not been switched. A successful live owner login remains unverified because the source plaintext password is unavailable.
**Target:** BMW-GYM-India Supabase PostgreSQL, project ref `vcnhlkvppwdlhawyrsly`.
**Runtime target:** Node.js + Express + Prisma 6.19.3. MongoDB remains the rollback source.

## 1. Audit summary

The application is a CommonJS Express API and a React/Vite SPA. The Prisma schema and initial migration contain only the three implemented data models: `Gym`, `User`, and `Member`. The migration report records 1 Gym, 4 Users, and 2 Members in PostgreSQL, preserving source IDs and password hashes.

The active runtime surface is smaller than the repository's module directory names imply:

- Implemented Mongoose schemas: `Gym`, `User`, and `Member`.
- Empty model placeholders: `Attendance`, `Membership`, `MembershipPlan`, `MembershipRequest`, `Notification`, and `Payment`.
- Implemented controllers: authentication, members, and staff.
- Empty controller placeholders: attendance, enquiry, membership, payment, plans, and reports.
- Empty route placeholders: attendance, enquiry, membership, payment, plans, and reports. `app.js` does not mount these routes.
- Empty services: membership, notification, and payment. The membership expiry job, error middleware module, role middleware module, Cloudinary config, and several utility/validator modules are also empty.
- The client exposes real login, dashboard, and member pages. Membership plans, subscriptions, attendance, payments, enquiries, reports, and settings are explicit “Coming soon” placeholders. Forgot-password is present as a file but is not routed.

The runtime migration must preserve those incomplete modules as placeholders. It must not invent Prisma models, API behavior, or frontend functionality for them.

## 2. Audited runtime files and contracts

### Database consumers and retained MongoDB assets

The active runtime now uses the shared Prisma client for startup, health checks, tenant resolution, authentication, staff, and member operations. The gym and gym-owner setup scripts also use Prisma. `server/src/config/database.js` remains only as a compatibility alias to the Prisma connection; it does not connect to MongoDB.

MongoDB references are limited to retained rollback and archive assets:

- `server/src/scripts/preflightMongoArchive.js`: isolated backup restore/validation utility. It imports Mongoose to access the MongoDB driver and must remain usable.
- `server/src/models/Gym.js`, `User.js`, and `Member.js`: legacy Mongoose schemas retained for rollback investigation; no active route or startup path imports them.
- `server/.env`: the existing local `MONGODB_URI` is retained for rollback configuration; active application code does not reference it.

Mongoose and its MongoDB driver dependency remain installed because the archive utility requires them. The tracked `server/.env.example` no longer advertises `MONGODB_URI` as an application runtime setting.

The frontend has one Axios client in `client/src/services/api.js`: base path `/api/v1`, `withCredentials: true`, and development-only `X-Tenant-Slug` from `VITE_TENANT_SLUG` (fallback `bmw-gym`). In production it sends no tenant override and relies on host-based resolution.

The active browser API calls are:

- `POST /auth/login`, `GET /auth/me`, and `POST /auth/logout`.
- `GET /members` for dashboard/list/search/pagination, `POST /members`, `GET /members/:id`, and `PATCH /members/:id`.
- The server additionally provides `PATCH /members/:id/deactivate`, although no current client page calls it.

The server also mounts read-only/public gym lookup, tenant-context and RBAC test routes, and staff create/list routes. Preserve their existing paths and response shapes. Other route files are empty and are not mounted.

### Authentication and tenant invariants

- Login is gym-specific and compares normalized email within the resolved `gymId`.
- Passwords use bcrypt cost 12. `User.passwordHash` is excluded by Mongoose by default; Prisma queries must select it only for login and must never serialize it.
- Successful login signs a one-day JWT with `userId` and `gymId` and sets the HttpOnly `accessToken` cookie. Logout clears that cookie. `/auth/me` returns the existing user response fields.
- Protected requests re-read the user, reject inactive users, and compare the JWT gym ID with the database gym ID. Tenant middleware separately compares the authenticated user to the resolved gym.
- Development tenant resolution honors `X-Tenant-Slug`; production derives a single slug from `BASE_DOMAIN`. A client-supplied `gymId` is not an authorization source.
- Owner/staff role and permission middleware should remain unchanged except for Prisma record access compatibility.
- Member create/update/deactivate operations must scope every User and Member lookup/update by trusted `req.gym.id`. Creation and linked status changes must remain transactional.
- Existing member responses use `_id` and `userId` as a populated user object. Prisma results need an explicit serializer to preserve that shape and omit `passwordHash`.

### Prisma and migration review

- `server/prisma/schema.prisma` contains only the migrated Gym/User/Member models. IDs are `VARCHAR(24)` strings; the schema includes the tenant composite relation, enum types, JSONB fields, timestamps, and per-gym unique indexes.
- `server/prisma/migrations/20261202235000_initial_schema/migration.sql` matches that schema and is already deployed. Do not recreate the schema, reset it, or regenerate IDs.
- `docs/mongodb-to-postgresql-field-mapping.md` records source mapping and conversion risks. The successful import report is `server/migration-reports/preflight-2026-12-02T20-11-38-214Z.json`.
- Prisma CLI/client are declared at 6.19.3. `prisma.config.ts` loads dotenv and reads `DATABASE_URL`; the guarded migration utility uses `DIRECT_URL` for schema deployment.
- The target connection was previously verified against the Dashboard and the migration report. Never print or log connection values.

## 3. Baseline verification

- Client `npm run build`: passed before runtime changes.
- Client `npm run lint`: completed with existing warnings for render-time `Date`, effect state updates, Fast Refresh exports, and unused `Phone`/`Mail` imports. These are unrelated to the database migration.
- The server test script now runs `node --test`. The current suite passes 20 tests covering migration preflight safeguards, authentication/JWT/cookies, tenant resolution/isolation, staff and member operations, and safe database error mapping.
- The target has no separate staging URL. Do not run mutation-based tests against migrated records. Use mocked tests for writes and read-only database smoke tests for deployed data unless an isolated test database is explicitly configured.
- The actual owner plaintext password is not part of the backup or migration report. Do not attempt to recover or change it. A real successful-password login check requires an authorized local sign-in; automated tests can verify bcrypt/JWT/cookie behavior with test fixtures.
- Only one gym is currently present, so cross-gym live integration requires a second tenant fixture. Do not add a production tenant merely for testing; verify tenant predicates with mocked tests and retain the composite foreign key.

## 4. Runtime implementation progress

- Added the shared Prisma client and lifecycle methods, switched server startup/shutdown and health checks to PostgreSQL, and added centralized safe Prisma error responses.
- Ported tenant resolution, authentication, staff, and member queries to Prisma. Tenant-owned reads and writes use the resolved gym context; member and linked-user changes remain transactional.
- Converted the gym and gym-owner utility scripts to Prisma without executing them. The legacy database connector now delegates to the shared Prisma connection.
- Kept the archive preflight utility and Mongoose models for backup validation/rollback support. No PostgreSQL data or MongoDB data was modified during this runtime implementation.
- Client files have not been changed. Client build and lint were rerun after the runtime changes; the build passed and lint reports only the baseline warnings above.
- Prisma CLI and client both report version 6.19.3; `prisma validate` passes.
- Read-only Prisma connections using both configured database URLs identified the approved project. Public tables are `Gym`, `Member`, `User`, and `_prisma_migrations`; the application records remain 1 Gym, 4 Users, and 2 Members. Read-only checks found no missing Gym/tenant-user relationships and no non-bcrypt user hashes.
- The backend started through `server.js`, returned HTTP 200 from health and public-gym endpoints, and shut down through its Prisma lifecycle. No data writes were made during these checks.
- Login, tenant isolation, and member/staff writes are exercised with fixtures/mocks. No second Gym exists for live cross-tenant testing, and no known owner plaintext password is available for a live successful login. Production login and real cross-tenant E2E verification therefore remain explicit rollout checks.
- Production traffic has not been switched; MongoDB and its backup remain untouched.

## 5. Implementation sequence

### Phase 2 — Prisma runtime foundation

1. Add a shared `server/src/config/prisma.js` singleton with explicit connect/disconnect and safe logging.
2. Replace the Mongo connection bootstrap with Prisma startup; add graceful HTTP and database shutdown.
3. Make `/api/v1/health` report PostgreSQL connectivity without exposing errors or credentials.
4. Route errors through a centralized Express error handler that maps known Prisma errors to safe API responses.

Acceptance: startup connects to the configured PostgreSQL target, health confirms database readiness, and shutdown disconnects Prisma cleanly.

### Phase 3 — Authentication and tenant resolution

1. Port tenant slug lookup/cache to `prisma.gym.findUnique` while preserving `req.gym` compatibility and subdomain/header behavior.
2. Port login, `/auth/me`, logout, token verification, active-user checks, and staff role/permission checks.
3. Select `passwordHash` only for login, compare it with bcrypt, and exclude it from every response.
4. Keep database failures distinct from invalid/expired JWT responses.

Acceptance: cookie, JWT, status, role, and tenant behavior remain compatible; invalid/expired tokens stay unauthorized and database failures reach centralized error handling.

### Phase 4 — Staff and member operations

1. Port staff create/list using `gymId`, existing permission validation, and bcrypt cost 12.
2. Port member create/list/search/detail/update/deactivate using Prisma transactions where records are linked.
3. Preserve pagination, filters, response envelopes, `_id`, populated `userId`, and error behavior.
4. Keep member/user status changes and all mutations scoped to the resolved gym.

Acceptance: mocked write tests cover create/update/deactivate without writing duplicate production data; read-only integration checks validate existing records.

### Phase 5 — Remaining modules and runtime dependencies

1. Keep empty modules and client “Coming soon” pages as placeholders; they have no mounted routes, schemas, or stored data to migrate.
2. Convert `createGym` and `createGymOwner` scripts to Prisma, but do not execute either against the migrated target.
3. Remove Mongoose from production runtime imports. Keep it only as a development dependency if required by the archive preflight utility.
4. Keep the archive utility and legacy Mongoose model files available for migration/rollback investigation; do not delete the MongoDB backup or database.

Acceptance: no mounted production route or startup path imports Mongoose or requires `MONGODB_URI`. The preflight utility remains usable as a development-only tool.

### Phase 6 — Frontend compatibility

Keep the current Axios base URL, credentials, development tenant header, routes, pages, styling, and API calls. Change frontend code only if an actual migrated API response requires a compatibility fix.

Acceptance: production build and lint remain successful, and existing auth/member pages consume the same response shapes.

### Phase 7 — Verification and rollback

1. Add server tests for Prisma client lifecycle, API contracts, auth/JWT handling, authorization, tenant scope, and member/staff behavior.
2. Run read-only PostgreSQL checks for the migrated Gym/User/Member data and constraints.
3. Do not test create/update/deactivate against the live migrated rows; use mocks or an isolated database.
4. Start the local backend against the existing configuration and smoke-test health/public tenant lookup. Do not switch production traffic.
5. Document exact rollback: stop the PostgreSQL runtime, restore the previous MongoDB runtime/configuration without modifying MongoDB, and keep the PostgreSQL data untouched pending review.

## 6. Stop conditions and risks

- Stop if the configured target ref differs from BMW-GYM-India, expected tables/constraints are missing, or existing rows differ from the verified migration report.
- Stop if an active endpoint requires a missing Prisma model or undocumented data behavior. Do not invent business fields for the empty modules.
- Stop if a Prisma operation cannot enforce `gymId` scope or preserve the current response shape.
- Do not deploy additional schema changes unless needed by an audited active runtime feature and explicitly reviewed against existing tables.
- The application has not yet been switched to Prisma runtime; this plan is an audit deliverable, not a completion claim.
