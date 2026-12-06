# MongoDB to PostgreSQL Field Mapping and Migration Design

**Status:** The initial Prisma migration is applied to BMW-GYM-India and all 7 verified backup records are imported and reconciled. The active application code now uses Prisma/PostgreSQL; production traffic has not been switched, and MongoDB remains untouched as the rollback source.
**Scope:** The existing `Gym`, `User`, and `Member` Mongoose models and their Prisma equivalents.

## 1. Verification and backup availability

- `prisma` and `@prisma/client` are installed at version 6.19.3 and declared in `server/package.json`.
- The `prisma-client-js` generator uses its default output, `server/node_modules/@prisma/client`. Prisma Client generation completed successfully.
- `server/prisma/schema.prisma` validated with Prisma CLI 6.19.3.
- Final Prisma validation, generation, and schema-diff checks used a placeholder `DATABASE_URL` and `DOTENV_CONFIG_PATH` pointed to a nonexistent file; they did not connect to a database. The preflight utility does not load environment files.
- The supplied `C:\BMW-GYM-Backups\bmw_gym_saas.archive.gz` is a 1,645-byte gzip-compressed MongoDB archive. Its SHA-256 is `64fe68976328ce8e58dca001e833082bb011857463fb5cb38d8a1ed0203b4241`.
- Archive inspection found these namespaces and counts:

  | Collection | Documents |
  |---|---:|
  | `gyms` | 1 |
  | `users` | 4 |
  | `members` | 2 |
  | **Total** | **7** |

- Counts were obtained by restoring only those namespaces to a uniquely named temporary database on `127.0.0.1`, counting documents, and dropping that exact database. The backup file was not modified; no production URI or PostgreSQL connection was used. The temporary database was removed.
- MongoDB Database Tools 100.20.1 reported zero restore failures. It warned that the archive source is MongoDB `8.0.39-patch-a3d00565977` while the temporary local server is `8.3.8`; cross-version restore is unsupported. The warning was accepted for the approved database import; no production traffic switch is authorized.
- The standalone preflight was subsequently run against the same SHA-256-verified archive using an isolated temporary MongoDB `8.3.8` process. It validated 1 Gym, 4 Users, and 2 Members with zero validation errors, zero skipped records, no unexpected collections, and no unmapped fields. The report is written under the ignored `server/migration-reports/` directory.
- The MongoDB version difference remains a documented limitation of the accepted staging dry-run.
- `server/prisma/migrations/20261202235000_initial_schema/migration.sql` was generated from the Prisma schema and compared byte-for-byte with a fresh Prisma 6.19.3 schema diff. It was applied to the confirmed, initially empty BMW-GYM-India public schema.
- The import completed with 1 Gym, 4 Users, and 2 Members; no records were skipped. The post-import report confirms original IDs, bcrypt hashes, mapped fields, timestamps, version keys, same-gym relationships, all five required unique indexes, and all three validated foreign keys.
- The generated detailed report is `server/migration-reports/preflight-2026-12-02T20-11-38-214Z.json`. It records the target project ref, source/import counts, validation booleans, and the accepted MongoDB version warning, without recording credentials or password hashes.

The archive inventory matches the three implemented Mongoose models. It contains no `platformAdmins` collection, so any populated `Gym.createdBy` reference must be separately reconciled.

## 2. Source-to-target mapping

Mongo `_id` values and ObjectId references are to be serialized as their original 24-character hexadecimal strings. Target Prisma IDs deliberately have no generated default so imports can retain those values exactly.

### Gym (`gyms`)

| Mongo field | Prisma field | PostgreSQL representation | Mapping notes |
|---|---|---|---|
| `_id` | `id` | `VARCHAR(24)` primary key | `ObjectId.toHexString()`; preserve exactly. |
| `gymName` | `gymName` | `TEXT NOT NULL` | Required; Mongoose trims on assignment. |
| `slug` | `slug` | `TEXT NOT NULL UNIQUE` | Mongoose trims/lowercases and validates a slug pattern; Prisma does not enforce those transformations or the pattern. |
| `email` | `email` | Nullable `TEXT` | Mongoose trims/lowercases on assignment. |
| `phone` | `phone` | Nullable `TEXT` | Mongoose trims on assignment. |
| `address` | `address` | Nullable `JSONB` | Retains the nested object; `country` defaults to `"India"`. |
| `timezone` | `timezone` | `TEXT NOT NULL` | Default `"Asia/Kolkata"`. |
| `status` | `status` | PostgreSQL enum `GymStatus` | `active`, `suspended`, `cancelled`; default `active`. |
| `logo` | `logo` | `TEXT NOT NULL` | Default empty string. |
| `websiteSettings` | `websiteSettings` | `JSONB NOT NULL` | Nested `primaryColor` and `description`; defaults `"#198754"` and empty string. |
| `createdBy` | `createdBy` | Nullable `VARCHAR(24)` | ObjectId reference to `PlatformAdmin`; kept as a scalar because that model is not implemented. Do not add a foreign key until its source collection and relation are verified. |
| `createdAt`, `updatedAt` | `createdAt`, `updatedAt` | `TIMESTAMPTZ(3)` | Mongoose timestamps. Import the original values explicitly. |

### User (`users`)

| Mongo field | Prisma field | PostgreSQL representation | Mapping notes |
|---|---|---|---|
| `_id` | `id` | `VARCHAR(24)` primary key | Preserve the ObjectId string. |
| `gymId` | `gymId` | `VARCHAR(24) NOT NULL` | Required relation to `Gym.id`. |
| `name` | `name` | `TEXT NOT NULL` | Required; Mongoose trims on assignment. |
| `email` | `email` | `TEXT NOT NULL` | Required; Mongoose trims/lowercases on assignment. |
| `phone` | `phone` | Nullable `TEXT` | Mongoose trims on assignment. |
| `passwordHash` | `passwordHash` | `TEXT NOT NULL` | Copy the bcrypt hash byte-for-byte; never re-hash it or include it in reports/logs. |
| `role` | `role` | PostgreSQL enum `UserRole` | `GYM_OWNER`, `GYM_STAFF`, `GYM_MEMBER`. |
| `permissions` | `permissions` | `TEXT[] NOT NULL` | Default empty array. |
| `status` | `status` | PostgreSQL enum `UserStatus` | `active`, `inactive`, `blocked`; default `active`. |
| `lastLoginAt` | `lastLoginAt` | Nullable `TIMESTAMPTZ(3)` | Mongoose default is `null`. |
| `createdAt`, `updatedAt` | `createdAt`, `updatedAt` | `TIMESTAMPTZ(3)` | Import original timestamps; Prisma's `@updatedAt` does not populate raw SQL imports. |

Constraints/indexes: preserve unique `(gymId, email)` and the `gymId` lookup index. The additional unique `(gymId, id)` is a candidate key required by the tenant-safe composite member-to-user foreign key; `id` remains globally unique as the primary key.

### Member (`members`)

| Mongo field | Prisma field | PostgreSQL representation | Mapping notes |
|---|---|---|---|
| `_id` | `id` | `VARCHAR(24)` primary key | Preserve the ObjectId string. |
| `gymId` | `gymId` | `VARCHAR(24) NOT NULL` | Required relation to `Gym.id`. |
| `userId` | `userId` | `VARCHAR(24) NOT NULL` | ObjectId reference to a user in the same gym. |
| `memberCode` | `memberCode` | `TEXT NOT NULL` | Required; Mongoose trims and uppercases on assignment. |
| `dateOfBirth` | `dateOfBirth` | Nullable `TIMESTAMPTZ(3)` | Mongoose `Date`, default `null`; preserve the stored instant/milliseconds. |
| `gender` | `gender` | PostgreSQL enum `MemberGender` | `male`, `female`, `other`, `prefer_not_to_say`; default `prefer_not_to_say`. |
| `address` | `address` | Nullable `JSONB` | Nested string fields; defaults are empty strings except `country: "India"`. |
| `emergencyContact` | `emergencyContact` | Nullable `JSONB` | Nested `name`, `phone`, and `relationship`; defaults are empty strings. |
| `joiningDate` | `joiningDate` | `TIMESTAMPTZ(3) NOT NULL` | Default current time. |
| `notes` | `notes` | `VARCHAR(1000) NOT NULL` | Default empty string; matches the Mongoose 1,000-character limit. |
| `status` | `status` | PostgreSQL enum `MemberStatus` | `active`, `inactive`, `blocked`; default `active`. |
| `createdAt`, `updatedAt` | `createdAt`, `updatedAt` | `TIMESTAMPTZ(3)` | Import original timestamps. |

Constraints/indexes: preserve unique `(gymId, userId)`, unique `(gymId, memberCode)`, and the `gymId` lookup index. The composite `(gymId, userId)` foreign key references `User(gymId, id)` so a member cannot point to a user belonging to a different gym.

## 3. Mongoose/Prisma mismatches and conversion risks

1. **Mongoose version key:** Resolved in the Prisma design: each model has nullable `mongoVersion Int? @map("__v")`. The preflight validates that any stored `__v` is an integer.
2. **Normalization setters:** Prisma does not reproduce Mongoose setters. The preflight rejects noncanonical slug, name, email, phone, member code, and member nested strings, and detects duplicate emails/member codes after normalization. No records are silently rewritten.
3. **Nested JSON defaults:** The Prisma JSONB defaults match newly instantiated Mongoose documents, but SQL defaults apply to the whole JSON value, not individual nested keys. The preflight reports missing/explicit-null key counts; the staging importer fills only absent keys with model defaults and preserves explicit `null`.
4. **Validation not encoded in Prisma:** `Member.notes` now uses `VARCHAR(1000)`. The slug regular expression remains application-level validation; the preflight checks it, and Prisma write paths must continue to enforce it.
5. **`createdBy` target:** `createdBy` references an unimplemented `PlatformAdmin` model, and the archive contains no `platformAdmins` collection. Keep it as a nullable string; the staging import refuses any non-null unresolved reference.
6. **Foreign-key tightening:** Mongoose `ref` values do not enforce database foreign keys. PostgreSQL will. The preflight checks missing Gym/User references and members whose `gymId` differs from the referenced user's `gymId`; violations block the import.
7. **Enum drift:** Prisma enums accept only the values in the three models. The preflight rejects invalid historical values rather than silently coercing them.
8. **Uniqueness drift:** The preflight checks duplicate `(gymId, email)`, `(gymId, userId)`, `(gymId, memberCode)`, and duplicate slugs, including collisions after normalization. A conflict blocks the load.
9. **Timestamp semantics:** BSON dates are UTC instants with millisecond precision; `TIMESTAMPTZ(3)` is suitable. Preserve dates as instants and avoid converting date-of-birth values to local time/date-only values during this migration.
10. **Unknown collections/fields:** The verified archive contains only the three mapped collections. The preflight found no additional top-level document fields. It is allowlisted and records unknown collections/fields as errors; do not create undocumented Prisma models or discard unknown data without approval.
11. **Password selection behavior:** Mongoose `select: false` is not represented by Prisma. Prisma queries return `passwordHash` unless callers explicitly omit it; future runtime code must preserve the current non-disclosure behavior.
12. **ID generation and API shape:** Mongoose generates ObjectIds and documents expose `_id`; Prisma IDs have no default and are named `id`. Future Prisma create paths must explicitly generate compatible IDs, and API serializers must preserve the existing `_id` response shape where clients rely on it.

## 4. Preflight utility and remaining migration gates

`server/src/scripts/preflightMongoArchive.js` defaults to a dry run. It verifies the archive SHA-256 against the approved backup, starts a temporary MongoDB process on loopback with an isolated temporary data directory, restores without index creation, and validates only the three allowlisted collections. It checks ObjectId formats, required fields, enums, dates, bcrypt-hash format (without printing hashes), normalized uniqueness, references, same-gym ownership, `__v`, string limits, and unknown fields. Its JSON report contains counts, field names, document IDs for errors, and error codes; it does not include names, emails, hashes, or other field values. Temporary database files are removed when the process exits.

Run it from `server/` with the verified backup path and local tool paths:

```powershell
node .\src\scripts\preflightMongoArchive.js `
  --backup C:\BMW-GYM-Backups\bmw_gym_saas.archive.gz `
  --mongod "C:\Program Files\MongoDB\Server\8.3\bin\mongod.exe" `
  --mongorestore <path-to-mongorestore.exe>
```

Without `--apply`, the tool does not initialize Prisma, load `.env`, connect to PostgreSQL, or apply a migration; imported counts remain zero. Reports are written to the ignored `server/migration-reports/` directory. Focused Node.js tests cover normalized uniqueness, cross-gym references, invalid enums, target guards, ID/hash mapping, JSON defaults, and field-value redaction.

The approved apply path requires `--apply --confirm-target BMW-GYM-India`. On apply only, the utility loads the existing `server/.env` silently with dotenv, uses `DATABASE_URL` for the data connection and `DIRECT_URL` for Prisma migration deployment when present, and requires the exact approved project ref `vcnhlkvppwdlhawyrsly`. Before deploying, it inventories public tables and rejects non-extension-owned tables or conflicting enums. For recovery, it accepts only the exact expected Prisma schema with the sole approved migration checksum, the required unique indexes and tenant-safe foreign keys, and zero imported records; in that state it skips schema deployment and imports without overwriting tables. It imports in dependency order in a transaction and checks counts, IDs, field values, JSON defaults/nulls, bcrypt hash equality, timestamps, version keys, unique indexes, foreign keys, and tenant relationships before commit. Reports include only the target project name, host, and reference—not connection strings or credentials.

The user explicitly approved creating the initial schema and importing all 7 validated records into BMW-GYM-India. This approval does not authorize deleting MongoDB data or switching production traffic.

Both configured URLs were verified against the Dashboard connection details and successfully connected to project ref `vcnhlkvppwdlhawyrsly`. The first guarded deployment applied the approved schema but stopped before importing records because the new unique-index validator used an incorrect result-property casing. A read-only catalog check confirmed the actual indexes and foreign keys were present and all Gym/User/Member tables were empty. The validator was corrected; the utility then verified the existing migration checksum and empty schema, skipped redeployment, imported all 7 records, and completed post-import reconciliation. The successful report is `server/migration-reports/preflight-2026-12-02T20-11-38-214Z.json`; the stopped run is retained as `server/migration-reports/preflight-2026-12-02T20-07-59-062Z.json`.

MongoDB and its backup remain untouched and available for rollback. The running application remains on MongoDB; switching production traffic requires separate approval.
