# PostgreSQL Runtime Migration Report

**Status:** Prisma-backed runtime implemented and verified locally against the approved Supabase project. Production traffic has not been switched. Final owner-login and live cross-tenant checks remain pending.

## Runtime changes

- Centralized Prisma connection lifecycle and startup/shutdown handling.
- Switched health checks, tenant resolution, authentication, staff, and member operations from Mongoose queries to Prisma.
- Retained the existing Express routes, cookie/JWT contract, bcrypt verification, role/permission middleware, tenant header/subdomain resolution, and member `_id`/populated `userId` response compatibility.
- Kept new records tenant-scoped and generated explicit 24-character IDs. Member and linked-user writes remain transactional.
- Converted gym and gym-owner utility scripts to Prisma. Neither script was executed.
- Left frontend source unchanged. Empty/unmounted modules remain placeholders; no additional Prisma models or API behavior were invented.
- Kept the MongoDB archive preflight tool and legacy Mongoose models. MongoDB, its backup, and migrated PostgreSQL rows were not modified during runtime work.

## Database and runtime verification

- Prisma CLI and `@prisma/client`: **6.19.3**.
- `prisma validate`: **passed**.
- Read-only connection tests using `DATABASE_URL` and `DIRECT_URL`: **passed**; both matched the approved BMW-GYM-India project reference.
- Public tables: `Gym`, `Member`, `User`, `_prisma_migrations`.
- Existing data: **1 Gym, 4 Users, 2 Members**.
- Read-only integrity checks: **0 missing Gym references, 0 missing tenant-bound User references, 0 non-bcrypt password hashes**.
- Local server startup/health/public-gym/shutdown smoke: **passed** (HTTP 200 for health and public gym).
- No live create, update, deactivate, migration, or import was run.

## Tests and frontend checks

- `server`: `npm test` — **22 passed, 0 failed**.
- Backend JavaScript syntax — **63 files passed**.
- `client`: `npm run build` — **passed**.
- `client`: `npm run lint` — **completed with existing warnings**: render-time `Date`, state updates in effects, Fast Refresh export, and unused `Phone`/`Mail` imports. No frontend files were changed.

The automated tests cover bcrypt/JWT/cookie behavior, invalid and expired tokens, tenant lookup and mismatch denial, gym-scoped staff/member operations, member transactional updates/deactivation, API serialization without password hashes, and safe Prisma error responses.

## Changed runtime files

- `server/src/config/prisma.js`, `server/src/config/database.js`
- `server/src/app.js`, `server/src/server.js`
- `server/src/controllers/authController.js`, `server/src/controllers/memberController.js`, `server/src/controllers/staffController.js`
- `server/src/middleware/authMiddleware.js`, `server/src/middleware/errorMiddleware.js`, `server/src/middleware/tenantMiddleware.js`
- `server/src/scripts/createGym.js`, `server/src/scripts/createGymOwner.js`
- `server/src/utils/generateObjectId.js`
- `server/src/tests/runtimeTestUtils.js`, `server/src/tests/authRuntime.test.js`
- `server/src/controllers/memberController.test.js`, `server/src/controllers/staffController.test.js`, `server/src/middleware/errorMiddleware.test.js`
- `server/src/routes/publicGymRoutes.test.js`
- `server/package.json`, `server/package-lock.json`
- `docs/postgresql-runtime-migration-plan.md`

The Prisma schema, initial migration, MongoDB mapping document, archive preflight utility, and import report are retained as previously created migration artifacts.

## Remaining verification and dependencies

- A live successful owner login was not attempted: the backup does not contain the owner's plaintext password. Fixture-based login tests pass. Verify the owner's login locally with their known password before rollout; do not reset or alter the bcrypt hash as part of this migration.
- There is only one gym in the target database. Cross-tenant predicates and mismatch denial pass mocked tests; live cross-tenant testing requires an approved second-tenant test environment and must not create production fixtures.
- Mongoose remains installed because the archive preflight utility uses its MongoDB driver and legacy Mongoose models are retained for rollback investigation. No mounted production route, startup path, or current database connector imports Mongoose.
- This report covers the PostgreSQL runtime milestone. It does not claim Cloudflare R2 integration or a production traffic switch.

## Rollback

No production traffic switch occurred, so the safe rollback is to keep the current MongoDB-backed production release active. If the Prisma runtime is deployed later and needs rollback:

1. Stop routing traffic to the Prisma-backed release.
2. Deploy the last known MongoDB-backed application release and restore its MongoDB connection configuration through the deployment's existing secret-management process.
3. Keep the MongoDB database and archive unchanged. Do not drop, reset, or overwrite PostgreSQL; preserve it for investigation.
4. Verify health and authentication against the restored MongoDB-backed release before resuming traffic.

Do not run rollback by deleting PostgreSQL tables or changing either database's records.

## Milestone 2B remaining-module audit

| Module | Audit result | Runtime/API status |
|---|---|---|
| Attendance | `Attendance.js`, controller, and route are empty. | Placeholder; not mounted; no client page/API integration. |
| Membership plans | `MembershipPlan.js`, controller, and route are empty. | Placeholder; client route is `ComingSoon`. |
| Memberships and requests | `Membership.js`, `MembershipRequest.js`, controller, and route are empty. | Placeholder; subscriptions client route is `ComingSoon`. |
| Payments | Model, controller, service, route, and validator are empty. | Placeholder; client route is `ComingSoon`. |
| Enquiries | Controller and route are empty; no model exists. | Placeholder; client route is `ComingSoon`. |
| Notifications | Model and service are empty; no API route/controller exists. | Placeholder; the UI notification button has no API integration. |
| Reports | Controller and route are empty. | Placeholder; client route is `ComingSoon`. |
| Membership expiry job | Job file is empty and no scheduler imports or starts it. | Not implemented or scheduled. |
| Public gym | Existing route resolves an active tenant through Prisma and returns `id`, `name`, `slug`, `timezone`, and `status`. | Implemented; response contract and suspended-tenant rejection now have tests. |

No MongoDB schema or business rules exist for the placeholder modules, so adding Prisma models or CRUD behavior would invent requirements. The existing Prisma schema correctly remains limited to Gym, User, and Member; no database migration was generated or run for this audit.

### Remaining MongoDB references

- `server/src/models/Gym.js`, `User.js`, and `Member.js` retain legacy Mongoose schema definitions; no mounted route or server startup imports them.
- `server/src/scripts/preflightMongoArchive.js` retains the isolated archive preflight reader. Its remaining MongoDB operations count source collections and read archive documents (`countDocuments` and `find({}).toArray()`); it is not an application route or background job.
- No active production route, service, scheduler, or startup connection performs MongoDB queries. Mongoose and MongoDB-related packages were not removed.

### Frontend/API scope and remaining tests

The client has active API calls for authentication and members. The membership-plan, subscription, attendance, payment, enquiry, and report screens are `ComingSoon`; no APIs or data were added for them. The 22 passing tests cover implemented runtime behavior, including public gym data and tenant mismatch denial. The requested attendance, plan CRUD, membership/renewal, payment, enquiry, notification, report, and expiry-job tests remain inapplicable until those modules have real requirements and implementations.

The public gym response is unchanged. No frontend source changes were necessary; build passes and lint completes with the previously noted warnings.

## Milestone 2C final verification

Verification was non-destructive. No schema migration/import, member create/update/deactivation, or MongoDB operation was issued. The Supabase read-only counts remained 1 Gym, 4 Users, and 2 Members.

| Check | Result | Evidence / limitation |
|---|---|---|
| Active startup and route imports | **PASS** | Server startup imports Prisma; mounted application routes/controllers use Prisma. No active middleware, controller, route, or scheduled job imports Mongoose. |
| Prisma connections and health | **PASS** | `DATABASE_URL` and `DIRECT_URL` connected to the confirmed project; local `/api/v1/health` returned connected. |
| Public gym lookup | **PASS** | `/api/v1/public/gym` returned the active `bmw-gym` tenant. |
| Authenticated `/auth/me` | **PASS** | The existing browser session returned HTTP 200 without exposing user details. |
| Owner login with known credentials | **NOT TESTED** | No owner/admin email-password pair was available in local environment configuration; no password was guessed or submitted. The login contract, bcrypt/JWT, and HttpOnly cookie behavior pass backend tests. |
| Logout cookie clearing | **PASS** | The local logout endpoint returned HTTP 200 and a clearing `accessToken` cookie with HttpOnly/SameSite attributes. The existing browser session was not logged out. |
| Dashboard and member list | **PASS** | Browser loaded the dashboard and existing member rows; list and detail API requests succeeded. |
| Member search | **PASS** | Browser search returned a matching existing member; the API completed the scoped search successfully. |
| Pagination | **PASS / LIMITED** | Read-only controller checks returned distinct records for pages 1 and 2 at limit 1. The UI rendered pagination, but the real dataset has only 2 records with a page size of 10, so a UI next-page transition was unavailable. |
| Member detail | **PASS** | The browser loaded the member profile and the API returned the record successfully. |
| Member create/update/deactivate | **NOT TESTED** | No clearly identified disposable test member exists. Both real migrated members were left untouched. |
| Tenant isolation | **PASS / LIMITED** | Code predicates and mock tests enforce `gymId`; unauthenticated `/auth/me` and member reads returned 401. Live cross-tenant verification is **NOT TESTED** because the database contains only one Gym. |
| Browser/API errors | **PASS / LIMITED** | Authenticated dashboard checks produced no unexpected browser console errors. Initial 401s were expected while no session was present. |

### Environment and runtime dependency audit

- Runtime Prisma schema/config reads `DATABASE_URL`; both configured URLs were checked without displaying their values. `DIRECT_URL` is not used by server request handling.
- Runtime environment names include `JWT_SECRET`, `BASE_DOMAIN`, `CLIENT_URL`, `NODE_ENV`, and `PORT`; the client uses `VITE_TENANT_SLUG` only in development. No secret values were printed.
- No active runtime references `MONGODB_URI` or `R2_*`. Mongoose remains only in the three legacy model definitions and the isolated archive preflight utility described above.
- The dashboard currently displays the migrated total/recent member data. Active-member, revenue, and attendance summary cards remain placeholders because those modules/APIs are not implemented; no mock data was added.

### Manual approval still required

- To test member writes, provide an isolated test database or explicitly approve a disposable test gym/member fixture. No production member was modified.
- To test cross-tenant access live, provide/approve a second test tenant or isolated environment. No tenant was created.
- A known owner credential must be supplied locally (never in chat) to run a controlled password login test. The browser's existing authenticated session was used only for read-only verification and was not logged out.

No production traffic switch occurred. Rollback remains deployment of the last known MongoDB-backed release; preserve both databases and the MongoDB archive.

## Milestone 2D — MongoDB runtime dependency disposition

| Check | Result | Evidence / limitation |
|---|---|---|
| Active startup and mounted routes | **PASS** | `server.js` connects through Prisma; `app.js` mounts Prisma-backed routes. No active route, middleware, controller, service, or scheduler imports Mongoose or uses MongoDB queries. |
| Runtime MongoDB connection | **PASS** | No active MongoDB connector or `MONGODB_URI` lookup remains. `server/src/config/database.js` is a compatibility alias to `connectPrisma`. |
| Archive and rollback assets | **PASS / RETAINED** | The archive preflight utility, MongoDB backup, import/mapping reports, legacy Mongoose models, and local rollback configuration are retained. No MongoDB data or backup was modified. |
| Mongoose packages | **RETAINED** | `preflightMongoArchive.js` imports Mongoose and uses its MongoDB driver, so removing Mongoose or its transitive driver would break the retained archive utility. |
| Environment template | **PASS** | Removed `MONGODB_URI` from `server/.env.example`. The existing local `server/.env` was not modified; no active application code references its rollback setting, and its value was not displayed. |

Remaining MongoDB references are intentional: the isolated archive preflight utility, three legacy model definitions, Mongoose/package-lock entries required by the utility, the local rollback-only `MONGODB_URI` setting, and historical MongoDB migration/architecture documentation. There is no active application MongoDB dependency. No MongoDB runtime code or package could safely be removed in this milestone without breaking the retained archive tooling.

### Milestone 2D validation

- `server`: `npm test` — **22 passed, 0 failed**.
- `npx prisma validate` — **passed**.
- Backend JavaScript syntax — **63 files passed**.
- `client`: `npm run build` — **passed**.
- `client`: `npm run lint` — **completed with existing warnings**; no lint errors.
- Local HTTP smoke checks — **passed**: PostgreSQL health and public gym lookup returned HTTP 200; unauthenticated `/auth/me` and `/members` requests were denied with HTTP 401. No database writes were made.
- No production database schema/data changes, MongoDB connections, backup changes, or credentialed login attempts were made.
