const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn, spawnSync } = require("node:child_process");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const { Prisma, PrismaClient } = require("../../generated/prisma");

const COLLECTIONS = {
  gyms: new Set([
    "_id", "gymName", "slug", "email", "phone", "address", "timezone",
    "status", "logo", "websiteSettings", "createdBy", "createdAt",
    "updatedAt", "__v",
  ]),
  users: new Set([
    "_id", "gymId", "name", "email", "phone", "passwordHash", "role",
    "permissions", "status", "lastLoginAt", "createdAt", "updatedAt",
    "__v",
  ]),
  members: new Set([
    "_id", "gymId", "userId", "memberCode", "dateOfBirth", "gender",
    "address", "emergencyContact", "joiningDate", "notes", "status",
    "createdAt", "updatedAt", "__v",
  ]),
};

const ENUMS = {
  gymStatus: new Set(["active", "suspended", "cancelled"]),
  userRole: new Set(["GYM_OWNER", "GYM_STAFF", "GYM_MEMBER"]),
  userStatus: new Set(["active", "inactive", "blocked"]),
  memberGender: new Set(["male", "female", "other", "prefer_not_to_say"]),
  memberStatus: new Set(["active", "inactive", "blocked"]),
};
const JSON_DEFAULTS = {
  "gyms.address": ["country"],
  "gyms.websiteSettings": ["primaryColor", "description"],
  "members.address": ["street", "city", "state", "postalCode", "country"],
  "members.emergencyContact": ["name", "phone", "relationship"],
};

const EXPECTED_ARCHIVE_SHA256 =
  "64fe68976328ce8e58dca001e833082bb011857463fb5cb38d8a1ed0203b4241";
const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$.{53}$/;
const OBJECT_ID_HEX = /^[0-9a-f]{24}$/;

function parseArgs(argv) {
  const options = {};
  for (let index = 2; index < argv.length; index += 1) {
    const key = argv[index];
    if (key === "--help") {
      options.help = true;
      continue;
    }
    if (key === "--apply") {
      options.apply = true;
      continue;
    }
    if (key === "--confirm-target") {
      if (!argv[index + 1]) {
        throw new Error("Target confirmation name is required.");
      }
      options.confirmTarget = argv[index + 1];
      index += 1;
      continue;
    }
    if (!key.startsWith("--") || !argv[index + 1]) {
      throw new Error("Invalid command-line arguments.");
    }
    options[key.slice(2)] = argv[index + 1];
    index += 1;
  }
  return options;
}

function showHelp() {
  console.log(
    "Usage: node preflightMongoArchive.js --backup <path> --mongod <path> " +
      "--mongorestore <path> [--report <path>] " +
      "[--apply --confirm-target BMW-GYM-India]"
  );
}

function getId(value) {
  if (value && typeof value.toHexString === "function") {
    return value.toHexString();
  }
  return typeof value === "string" ? value : null;
}

function isValidDate(value) {
  return value instanceof Date && Number.isFinite(value.getTime());
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function formatId(value) {
  const id = getId(value);
  return id && OBJECT_ID_HEX.test(id) ? id : null;
}

function getVersion(binaryPath) {
  return new Promise((resolve, reject) => {
    const child = spawn(binaryPath, ["--version"], { windowsHide: true });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      output += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error("Could not read the mongod version."));
        return;
      }
      const match = output.match(/db version v([^\s]+)/);
      resolve(match ? match[1] : "unknown");
    });
  });
}

function runProcess(binaryPath, args, outputLimit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const child = spawn(binaryPath, args, { windowsHide: true });
    let output = "";
    const capture = (chunk) => {
      if (output.length < outputLimit) {
        output += chunk.toString().slice(0, outputLimit - output.length);
      }
    };
    child.stdout.on("data", capture);
    child.stderr.on("data", capture);
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        const outputLower = output.toLowerCase();
        let failureCode = "RESTORE_FAILED";
        if (/unknown option|unrecognized option|must be used with/.test(outputLower)) {
          failureCode = "RESTORE_ARGUMENT_ERROR";
        } else if (/connection refused|server selection|connect failed/.test(outputLower)) {
          failureCode = "RESTORE_CONNECTION_FAILED";
        } else if (/archive|gzip|unsupported/.test(outputLower)) {
          failureCode = "RESTORE_ARCHIVE_ERROR";
        }
        reject(Object.assign(new Error("MongoDB archive restore failed."), {
          code: failureCode,
        }));
        return;
      }
      resolve(output);
    });
  });
}

async function findFreePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

async function waitForMongoPort(port, child, getStartupError) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (getStartupError() || child.exitCode !== null) {
      throw Object.assign(new Error("Could not start the isolated MongoDB server."), {
        code: "MONGODB_START_FAILED",
      });
    }
    const listening = await new Promise((resolve) => {
      const socket = net.createConnection({ host: "127.0.0.1", port });
      socket.once("connect", () => {
        socket.destroy();
        resolve(true);
      });
      socket.once("error", () => resolve(false));
    });
    if (listening) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw Object.assign(new Error("Timed out waiting for isolated MongoDB port."), {
    code: "MONGODB_START_TIMEOUT",
  });
}

async function waitForMongo(client, child, getStartupError, report) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (getStartupError()) {
      throw Object.assign(new Error("Could not start the isolated MongoDB server."), {
        code: "MONGODB_START_FAILED",
      });
    }
    if (child.exitCode !== null) {
      throw Object.assign(new Error("The isolated MongoDB server exited before becoming ready."), {
        code: "MONGODB_START_FAILED",
      });
    }
    try {
      await client.db("admin").command({ ping: 1 });
      return;
    } catch (error) {
      report.lastMongoPingError = error.name || "UNKNOWN";
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw Object.assign(new Error("Timed out waiting for the isolated MongoDB server."), {
    code: "MONGODB_START_TIMEOUT",
  });
}

function addError(report, collection, document, field, code) {
  const id = getId(document && document._id);
  report.errors.push({
    collection,
    id: id && OBJECT_ID_HEX.test(id) ? id : null,
    field,
    code,
  });
}

function validateString(report, collection, document, field, options = {}) {
  const value = document[field];
  if (typeof value !== "string" || (!options.allowEmpty && value.trim() === "")) {
    addError(report, collection, document, field, "INVALID_STRING");
    return;
  }
  if (options.canonical && value !== options.canonical(value)) {
    addError(report, collection, document, field, "NON_CANONICAL_STRING");
  }
}

function validateId(report, collection, document, field, required = true) {
  const value = document[field];
  if (value == null && !required) return;
  if (!formatId(value)) {
    addError(report, collection, document, field, "INVALID_OBJECT_ID");
  }
}

function validateDate(report, collection, document, field, required = false) {
  const value = document[field];
  if (value == null && !required) return;
  if (!isValidDate(value)) {
    addError(report, collection, document, field, "INVALID_DATE");
  }
}

function recordJsonDefaultCoverage(report, collection, document) {
  for (const [pathName, keys] of Object.entries(JSON_DEFAULTS)) {
    const [targetCollection, field] = pathName.split(".");
    if (targetCollection !== collection) continue;
    const coverage = report.jsonDefaultCoverage[pathName];
    coverage.documentsSeen += 1;
    if (!Object.prototype.hasOwnProperty.call(document, field)) {
      coverage.absentDocuments += 1;
      continue;
    }
    if (document[field] === null) {
      coverage.explicitNullDocuments += 1;
      continue;
    }
    if (!isObject(document[field])) continue;
    coverage.presentObjects += 1;
    for (const key of keys) {
      if (!Object.prototype.hasOwnProperty.call(document[field], key)) {
        coverage.missingKeys[key] += 1;
      } else if (document[field][key] === null) {
        coverage.explicitNullKeys[key] += 1;
      }
    }
  }
}

function validateRecord(report, extraFields, collection, document) {
  recordJsonDefaultCoverage(report, collection, document);
  validateId(report, collection, document, "_id");
  for (const field of Object.keys(document)) {
    if (!COLLECTIONS[collection].has(field)) {
      extraFields[collection].add(field);
    }
  }
  for (const field of ["createdAt", "updatedAt"]) {
    validateDate(report, collection, document, field, true);
  }
  if (document.__v != null && !Number.isInteger(document.__v)) {
    addError(report, collection, document, "__v", "INVALID_VERSION_KEY");
  }

  if (collection === "gyms") {
    validateString(report, collection, document, "gymName");
    validateString(report, collection, document, "slug", {
      canonical: (value) => value.trim().toLowerCase(),
    });
    validateString(report, collection, document, "timezone");
    validateString(report, collection, document, "logo", { allowEmpty: true });
    if (typeof document.slug === "string" &&
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(document.slug)) {
      addError(report, collection, document, "slug", "INVALID_SLUG");
    }
    if (document.email != null) {
      validateString(report, collection, document, "email", {
        allowEmpty: true,
        canonical: (value) => value.trim().toLowerCase(),
      });
    }
    if (document.phone != null) {
      validateString(report, collection, document, "phone", {
        allowEmpty: true,
        canonical: (value) => value.trim(),
      });
    }
    if (!ENUMS.gymStatus.has(document.status)) {
      addError(report, collection, document, "status", "INVALID_ENUM");
    }
    if (document.address != null && !isObject(document.address)) {
      addError(report, collection, document, "address", "INVALID_JSON_OBJECT");
    }
    if (!isObject(document.websiteSettings)) {
      addError(report, collection, document, "websiteSettings", "INVALID_JSON_OBJECT");
    }
    for (const [field, keys] of [
      ["address", ["street", "city", "state", "postalCode", "country"]],
      ["websiteSettings", ["primaryColor", "description"]],
    ]) {
      const nested = document[field];
      if (!isObject(nested)) continue;
      for (const key of keys) {
        if (nested[key] != null && typeof nested[key] !== "string") {
          addError(report, collection, document, `${field}.${key}`, "INVALID_STRING");
        }
      }
    }
    validateId(report, collection, document, "createdBy", false);
  }

  if (collection === "users") {
    validateId(report, collection, document, "gymId");
    validateString(report, collection, document, "name", {
      canonical: (value) => value.trim(),
    });
    validateString(report, collection, document, "email", {
      canonical: (value) => value.trim().toLowerCase(),
    });
    if (document.phone != null) {
      validateString(report, collection, document, "phone", {
        allowEmpty: true,
        canonical: (value) => value.trim(),
      });
    }
    validateString(report, collection, document, "passwordHash");
    if (typeof document.passwordHash === "string" &&
        !BCRYPT_HASH.test(document.passwordHash)) {
      addError(report, collection, document, "passwordHash", "INVALID_BCRYPT_HASH");
    }
    if (!ENUMS.userRole.has(document.role)) {
      addError(report, collection, document, "role", "INVALID_ENUM");
    }
    if (!ENUMS.userStatus.has(document.status)) {
      addError(report, collection, document, "status", "INVALID_ENUM");
    }
    if (!Array.isArray(document.permissions) ||
        document.permissions.some((permission) => typeof permission !== "string")) {
      addError(report, collection, document, "permissions", "INVALID_STRING_ARRAY");
    }
    validateDate(report, collection, document, "lastLoginAt");
  }

  if (collection === "members") {
    validateId(report, collection, document, "gymId");
    validateId(report, collection, document, "userId");
    validateString(report, collection, document, "memberCode", {
      canonical: (value) => value.trim().toUpperCase(),
    });
    validateDate(report, collection, document, "dateOfBirth");
    validateDate(report, collection, document, "joiningDate", true);
    validateString(report, collection, document, "notes", {
      allowEmpty: true,
      canonical: (value) => value.trim(),
    });
    if (typeof document.notes === "string" && document.notes.length > 1000) {
      addError(report, collection, document, "notes", "NOTES_TOO_LONG");
    }
    if (!ENUMS.memberGender.has(document.gender)) {
      addError(report, collection, document, "gender", "INVALID_ENUM");
    }
    if (!ENUMS.memberStatus.has(document.status)) {
      addError(report, collection, document, "status", "INVALID_ENUM");
    }
    for (const field of ["address", "emergencyContact"]) {
      if (document[field] != null && !isObject(document[field])) {
        addError(report, collection, document, field, "INVALID_JSON_OBJECT");
      }
    }
    for (const [field, keys] of [
      ["address", ["street", "city", "state", "postalCode", "country"]],
      ["emergencyContact", ["name", "phone", "relationship"]],
    ]) {
      const nested = document[field];
      if (!isObject(nested)) continue;
      for (const key of keys) {
        if (nested[key] == null) continue;
        if (typeof nested[key] !== "string") {
          addError(report, collection, document, `${field}.${key}`, "INVALID_STRING");
        } else if (nested[key] !== nested[key].trim()) {
          addError(report, collection, document, `${field}.${key}`, "NON_CANONICAL_STRING");
        }
      }
    }
  }
}

function checkDuplicates(report, documents) {
  const checks = [
    ["gyms", (doc) => doc.slug?.trim().toLowerCase(), "slug"],
    ["users", (doc) => `${getId(doc.gymId)}|${doc.email?.trim().toLowerCase()}`, "gymId_email"],
    ["members", (doc) => `${getId(doc.gymId)}|${getId(doc.userId)}`, "gymId_userId"],
    ["members", (doc) => `${getId(doc.gymId)}|${doc.memberCode?.trim().toUpperCase()}`, "gymId_memberCode"],
  ];
  for (const [collection, keyFor, field] of checks) {
    const first = new Map();
    for (const document of documents[collection]) {
      const key = keyFor(document);
      if (key === undefined || key.includes("undefined|")) continue;
      const previous = first.get(key);
      if (previous) {
        addError(report, collection, document, field, "DUPLICATE_CONSTRAINT");
        addError(report, collection, previous, field, "DUPLICATE_CONSTRAINT");
      } else {
        first.set(key, document);
      }
    }
  }

  const usersById = new Map(
    documents.users.map((user) => [getId(user._id), user])
  );
  const gymsById = new Set(documents.gyms.map((gym) => getId(gym._id)));
  for (const user of documents.users) {
    if (!gymsById.has(getId(user.gymId))) {
      addError(report, "users", user, "gymId", "MISSING_GYM_REFERENCE");
    }
  }
  for (const member of documents.members) {
    if (!gymsById.has(getId(member.gymId))) {
      addError(report, "members", member, "gymId", "MISSING_GYM_REFERENCE");
    }
    const user = usersById.get(getId(member.userId));
    if (!user) {
      addError(report, "members", member, "userId", "MISSING_USER_REFERENCE");
    } else if (getId(user.gymId) !== getId(member.gymId)) {
      addError(report, "members", member, "gymId", "CROSS_GYM_USER_REFERENCE");
    }
  }
  for (const gym of documents.gyms) {
    if (gym.createdBy != null) {
      report.warnings.push({
        collection: "gyms",
        id: formatId(gym._id),
        field: "createdBy",
        code: "PLATFORM_ADMIN_REFERENCE_UNRESOLVED",
      });
    }
  }
}

const TARGET_PROJECT_NAME = "BMW-GYM-India";
const TARGET_PROJECT_REF = "vcnhlkvppwdlhawyrsly";
const EXPECTED_MIGRATION_NAME = "20261202235000_initial_schema";
const EXPECTED_TARGET_TABLES = new Set([
  "Gym",
  "Member",
  "User",
  "_prisma_migrations",
]);
const EXPECTED_TARGET_ENUMS = new Set([
  "GymStatus",
  "UserRole",
  "UserStatus",
  "MemberGender",
  "MemberStatus",
]);
const REQUIRED_UNIQUE_INDEXES = new Set([
  "Gym_slug_key",
  "User_gymId_email_key",
  "User_gymId_id_key",
  "Member_gymId_userId_key",
  "Member_gymId_memberCode_key",
]);
const REQUIRED_FOREIGN_KEYS = new Map([
  ["User_gymId_fkey", {
    sourceTable: "User",
    sourceColumns: ["gymId"],
    targetTable: "Gym",
    targetColumns: ["id"],
  }],
  ["Member_gymId_fkey", {
    sourceTable: "Member",
    sourceColumns: ["gymId"],
    targetTable: "Gym",
    targetColumns: ["id"],
  }],
  ["Member_gymId_userId_fkey", {
    sourceTable: "Member",
    sourceColumns: ["gymId", "userId"],
    targetTable: "User",
    targetColumns: ["gymId", "id"],
  }],
]);

function getSupabaseProject(parsedConnectionString, field) {
  let parsedUrl;
  try {
    parsedUrl = new URL(parsedConnectionString);
  } catch {
    throw Object.assign(new Error(`${field} is not a valid URL.`), {
      code: "DATABASE_URL_INVALID",
    });
  }
  if (!["postgres:", "postgresql:"].includes(parsedUrl.protocol)) {
    throw Object.assign(new Error(`${field} must use PostgreSQL.`), {
      code: "DATABASE_URL_INVALID",
    });
  }

  const host = parsedUrl.hostname.toLowerCase();
  let projectRef = null;
  const directHostMatch = host.match(/^db\.([a-z0-9-]{5,40})\.supabase\.co$/);
  if (directHostMatch) {
    projectRef = directHostMatch[1];
  } else if (host.endsWith(".pooler.supabase.com")) {
    const usernameParts = decodeURIComponent(parsedUrl.username).split(".");
    projectRef = usernameParts.find((part) =>
      /^[a-z0-9-]{5,40}$/.test(part) && part !== "postgres"
    );
    if (!projectRef) {
      const poolHostMatch = host.match(/^([a-z0-9-]{5,40})\.pooler\.supabase\.com$/);
      projectRef = poolHostMatch && poolHostMatch[1];
    }
  }
  if (!projectRef) {
    throw Object.assign(new Error(`${field} does not identify a Supabase project.`), {
      code: "SUPABASE_PROJECT_REF_UNRESOLVED",
    });
  }

  return { host, projectRef };
}

function getTargetDatabaseConfig(options) {
  if (options.confirmTarget !== TARGET_PROJECT_NAME) {
    throw Object.assign(new Error("Explicit BMW-GYM-India target confirmation is required."), {
      code: "TARGET_CONFIRMATION_REQUIRED",
    });
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw Object.assign(new Error("DATABASE_URL is not configured."), {
      code: "DATABASE_URL_MISSING",
    });
  }

  const target = getSupabaseProject(databaseUrl, "DATABASE_URL");
  if (target.projectRef !== TARGET_PROJECT_REF) {
    throw Object.assign(new Error("DATABASE_URL does not target the approved Supabase project."), {
      code: "DATABASE_PROJECT_REF_MISMATCH",
    });
  }
  const directUrl = process.env.DIRECT_URL;
  const migrationTarget = directUrl
    ? getSupabaseProject(directUrl, "DIRECT_URL")
    : target;
  if (migrationTarget.projectRef !== target.projectRef) {
    throw Object.assign(new Error("DATABASE_URL and DIRECT_URL target different projects."), {
      code: "DATABASE_PROJECT_REF_MISMATCH",
    });
  }

  return {
    databaseUrl,
    migrationUrl: directUrl || databaseUrl,
    projectName: TARGET_PROJECT_NAME,
    projectRef: target.projectRef,
    host: target.host,
  };
}

function checkTargetConstraints(indexes, foreignKeys) {
  const uniqueIndexNames = new Set(
    indexes.filter((index) => index.isUnique).map((index) => index.name)
  );
  const foreignKeysByName = new Map(
    foreignKeys.map((foreignKey) => [foreignKey.name, foreignKey])
  );
  const uniqueIndexesMatch = Array.from(REQUIRED_UNIQUE_INDEXES)
    .every((name) => uniqueIndexNames.has(name));
  const foreignKeysMatch = Array.from(REQUIRED_FOREIGN_KEYS).every(([name, expected]) => {
    const actual = foreignKeysByName.get(name);
    return actual &&
      actual.sourceTable === expected.sourceTable &&
      JSON.stringify(actual.sourceColumns) === JSON.stringify(expected.sourceColumns) &&
      actual.targetTable === expected.targetTable &&
      JSON.stringify(actual.targetColumns) === JSON.stringify(expected.targetColumns) &&
      actual.validated === true &&
      actual.deleteAction === "r" &&
      actual.updateAction === "c";
  });
  return {
    uniqueIndexesMatch,
    foreignKeysMatch,
    requiredUniqueIndexes: Array.from(REQUIRED_UNIQUE_INDEXES),
    requiredForeignKeys: Array.from(REQUIRED_FOREIGN_KEYS.keys()),
  };
}

async function inspectTargetConstraints(prisma) {
  const indexes = await prisma.$queryRaw`
    SELECT indexname AS name,
      indexdef LIKE 'CREATE UNIQUE INDEX%' AS "isUnique"
    FROM pg_indexes
    WHERE schemaname = 'public'
  `;
  const foreignKeys = await prisma.$queryRaw`
    SELECT constraint_row.conname AS name,
      source.relname AS "sourceTable",
      ARRAY(
        SELECT attribute.attname
        FROM unnest(constraint_row.conkey) WITH ORDINALITY AS key(attnum, position)
        JOIN pg_attribute attribute
          ON attribute.attrelid = constraint_row.conrelid
          AND attribute.attnum = key.attnum
        ORDER BY key.position
      ) AS "sourceColumns",
      target.relname AS "targetTable",
      ARRAY(
        SELECT attribute.attname
        FROM unnest(constraint_row.confkey) WITH ORDINALITY AS key(attnum, position)
        JOIN pg_attribute attribute
          ON attribute.attrelid = constraint_row.confrelid
          AND attribute.attnum = key.attnum
        ORDER BY key.position
      ) AS "targetColumns",
      constraint_row.convalidated AS validated,
      constraint_row.confdeltype AS "deleteAction",
      constraint_row.confupdtype AS "updateAction"
    FROM pg_constraint constraint_row
    JOIN pg_class source ON source.oid = constraint_row.conrelid
    JOIN pg_namespace namespace ON namespace.oid = source.relnamespace
    JOIN pg_class target ON target.oid = constraint_row.confrelid
    WHERE namespace.nspname = 'public'
      AND constraint_row.contype = 'f'
  `;
  return checkTargetConstraints(indexes, foreignKeys);
}

function loadServerEnvironment() {
  const envPath = path.resolve(__dirname, "..", "..", ".env");
  const result = dotenv.config({ path: envPath, quiet: true });
  if (result.error) {
    throw Object.assign(new Error("Unable to load the existing server environment file."), {
      code: "SERVER_ENV_LOAD_FAILED",
    });
  }
}

function assertExpectedMigrationSet() {
  const migrationRoot = path.resolve(__dirname, "..", "..", "prisma", "migrations");
  const migrationDirectories = fs.readdirSync(migrationRoot)
    .filter((name) => fs.statSync(path.join(migrationRoot, name)).isDirectory());
  if (migrationDirectories.length !== 1 ||
      migrationDirectories[0] !== EXPECTED_MIGRATION_NAME) {
    throw Object.assign(new Error("Unexpected Prisma migration set."), {
      code: "UNEXPECTED_MIGRATION_SET",
    });
  }
}

function applyTargetSchema(migrationUrl) {
  assertExpectedMigrationSet();
  const serverRoot = path.resolve(__dirname, "..", "..");
  const prismaCli = path.join(serverRoot, "node_modules", "prisma", "build", "index.js");
  if (!fs.existsSync(prismaCli)) {
    throw Object.assign(new Error("Prisma CLI is unavailable."), {
      code: "PRISMA_CLI_NOT_FOUND",
    });
  }
  const childEnv = {
    ...process.env,
    DATABASE_URL: migrationUrl,
    DOTENV_CONFIG_PATH: path.join(os.tmpdir(), `bmw-gym-no-dotenv-${process.pid}`),
  };
  const result = spawnSync(process.execPath, [
    prismaCli,
    "migrate",
    "deploy",
    "--config",
    "prisma.config.ts",
  ], {
    cwd: serverRoot,
    env: childEnv,
    stdio: "ignore",
    windowsHide: true,
    timeout: 120000,
  });
  if (result.error || result.status !== 0) {
    throw Object.assign(new Error("Prisma schema deployment failed."), {
      code: "TARGET_SCHEMA_MIGRATION_FAILED",
    });
  }
}

function toJsonValue(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw Object.assign(new Error("JSON number is not finite."), {
        code: "INVALID_JSON_NUMBER",
      });
    }
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value.toHexString === "function") {
    return value.toHexString();
  }
  if (Array.isArray(value)) return value.map(toJsonValue);
  if (isObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, toJsonValue(child)])
    );
  }
  throw Object.assign(new Error("Unsupported BSON value in JSON field."), {
    code: "UNSUPPORTED_JSON_VALUE",
  });
}

function addJsonField(data, document, field, defaults = {}) {
  if (!Object.prototype.hasOwnProperty.call(document, field)) return;
  if (document[field] === null) {
    data[field] = Prisma.DbNull;
    return;
  }
  const converted = toJsonValue(document[field]);
  if (!isObject(converted)) {
    throw Object.assign(new Error("Expected an object in a JSON field."), {
      code: "INVALID_JSON_OBJECT",
    });
  }
  data[field] = { ...defaults, ...converted };
}

function mapGym(document) {
  const data = {
    id: getId(document._id),
    gymName: document.gymName,
    slug: document.slug,
    email: document.email ?? null,
    phone: document.phone ?? null,
    timezone: document.timezone,
    status: document.status,
    logo: document.logo,
    createdBy: document.createdBy == null ? null : getId(document.createdBy),
    mongoVersion: document.__v ?? null,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
  addJsonField(data, document, "address", { country: "India" });
  addJsonField(data, document, "websiteSettings", {
    primaryColor: "#198754",
    description: "",
  });
  return data;
}

function mapUser(document) {
  return {
    id: getId(document._id),
    gymId: getId(document.gymId),
    name: document.name,
    email: document.email,
    phone: document.phone ?? null,
    passwordHash: document.passwordHash,
    role: document.role,
    permissions: document.permissions,
    status: document.status,
    lastLoginAt: document.lastLoginAt ?? null,
    mongoVersion: document.__v ?? null,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

function mapMember(document) {
  const data = {
    id: getId(document._id),
    gymId: getId(document.gymId),
    userId: getId(document.userId),
    memberCode: document.memberCode,
    dateOfBirth: document.dateOfBirth ?? null,
    gender: document.gender,
    joiningDate: document.joiningDate,
    notes: document.notes,
    status: document.status,
    mongoVersion: document.__v ?? null,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
  addJsonField(data, document, "address", {
    street: "",
    city: "",
    state: "",
    postalCode: "",
    country: "India",
  });
  addJsonField(data, document, "emergencyContact", {
    name: "",
    phone: "",
    relationship: "",
  });
  return data;
}

function datesMatch(source, target) {
  return source instanceof Date &&
    target instanceof Date &&
    source.getTime() === target.getTime();
}

function canonicalJson(value) {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (isObject(value)) {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, canonicalJson(value[key])])
    );
  }
  return value;
}

function expectedJsonField(document, field, defaults) {
  if (!Object.prototype.hasOwnProperty.call(document, field)) return defaults;
  if (document[field] === null) return null;
  return { ...defaults, ...toJsonValue(document[field]) };
}

function sameIds(source, target) {
  const sourceIds = source.map((record) => getId(record._id)).sort();
  const targetIds = target.map((record) => record.id).sort();
  return sourceIds.length === targetIds.length &&
    sourceIds.every((id, index) => id === targetIds[index]);
}

async function inspectTargetSchema(prisma, report) {
  const tables = await prisma.$queryRaw`
    SELECT relation.relname AS table_name,
      EXISTS (
        SELECT 1
        FROM pg_depend dependency
        JOIN pg_extension extension ON extension.oid = dependency.refobjid
        WHERE dependency.classid = 'pg_class'::regclass
          AND dependency.objid = relation.oid
          AND dependency.refclassid = 'pg_extension'::regclass
          AND dependency.deptype = 'e'
      ) AS extension_owned
    FROM pg_class relation
    JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'public'
      AND relation.relkind IN ('r', 'p')
    ORDER BY relation.relname
  `;
  report.existingPublicTables = tables.map((table) => ({
    name: table.table_name,
    extensionOwned: table.extension_owned,
  }));
  const nonExtensionTables = tables
    .filter((table) => !table.extension_owned)
    .map((table) => table.table_name)
    .sort();
  const existingEnums = await prisma.$queryRaw`
    SELECT typname AS name
    FROM pg_type
    JOIN pg_namespace ON pg_namespace.oid = pg_type.typnamespace
    WHERE pg_namespace.nspname = 'public'
      AND typtype = 'e'
  `;
  const enumNames = existingEnums.map((type) => type.name).sort();

  if (nonExtensionTables.length === 0 && enumNames.length === 0) {
    report.targetSchemaState = "empty";
    return "empty";
  }

  const expectedTables = Array.from(EXPECTED_TARGET_TABLES).sort();
  const expectedEnums = Array.from(EXPECTED_TARGET_ENUMS).sort();
  if (JSON.stringify(nonExtensionTables) !== JSON.stringify(expectedTables) ||
      JSON.stringify(enumNames) !== JSON.stringify(expectedEnums)) {
    throw Object.assign(new Error("Target schema does not match the approved empty or resume state."), {
      code: "TARGET_SCHEMA_CONFLICT",
    });
  }

  const schemaConstraints = await inspectTargetConstraints(prisma);
  if (!schemaConstraints.uniqueIndexesMatch || !schemaConstraints.foreignKeysMatch) {
    throw Object.assign(new Error("Existing target schema constraints do not match the approved design."), {
      code: "TARGET_SCHEMA_CONSTRAINTS_MISMATCH",
    });
  }

  const migrationDirectory = path.resolve(
    __dirname,
    "..",
    "..",
    "prisma",
    "migrations",
    EXPECTED_MIGRATION_NAME
  );
  const migrationChecksum = crypto.createHash("sha256")
    .update(fs.readFileSync(path.join(migrationDirectory, "migration.sql")))
    .digest("hex");
  const migrationRows = await prisma.$queryRaw`
    SELECT migration_name AS name,
      checksum,
      finished_at IS NOT NULL AND rolled_back_at IS NULL AS applied
    FROM public."_prisma_migrations"
    ORDER BY started_at
  `;
  if (migrationRows.length !== 1 ||
      migrationRows[0].name !== EXPECTED_MIGRATION_NAME ||
      migrationRows[0].checksum !== migrationChecksum ||
      migrationRows[0].applied !== true) {
    throw Object.assign(new Error("Existing Prisma migration history does not match the approved migration."), {
      code: "TARGET_MIGRATION_HISTORY_MISMATCH",
    });
  }

  const counts = await Promise.all([
    prisma.gym.count(),
    prisma.user.count(),
    prisma.member.count(),
  ]);
  if (counts.some((count) => count !== 0)) {
    throw Object.assign(new Error("Target database already contains BMW-GYM records."), {
      code: "TARGET_NOT_EMPTY",
    });
  }
  report.schemaConstraints = schemaConstraints;
  report.targetSchemaState = "already_migrated_empty";
  return "already_migrated";
}

async function importToTarget(options, documents, report) {
  report.importStatus = "running";
  let prisma = null;
  try {
    if (report.warnings.some((warning) =>
      warning.code === "PLATFORM_ADMIN_REFERENCE_UNRESOLVED"
    )) {
      throw Object.assign(new Error("Gym creator references are unresolved."), {
        code: "UNRESOLVED_GYM_CREATOR",
      });
    }
    loadServerEnvironment();
    const target = getTargetDatabaseConfig(options);
    report.targetProject = {
      name: target.projectName,
      ref: target.projectRef,
      host: target.host,
    };
    assertExpectedMigrationSet();
    prisma = new PrismaClient({
      datasources: { db: { url: target.databaseUrl } },
    });
    await prisma.$connect();
    const schemaState = await inspectTargetSchema(prisma, report);
    if (schemaState === "empty") {
      applyTargetSchema(target.migrationUrl);
      report.migrationApplied = true;
    } else {
      report.migrationApplied = false;
    }
    report.schemaConstraints = await inspectTargetConstraints(prisma);
    if (!report.schemaConstraints.uniqueIndexesMatch ||
        !report.schemaConstraints.foreignKeysMatch) {
      throw Object.assign(new Error("Applied schema constraints do not match the approved design."), {
        code: "TARGET_SCHEMA_CONSTRAINTS_MISMATCH",
      });
    }

    const beforeCounts = await Promise.all([
      prisma.gym.count(),
      prisma.user.count(),
      prisma.member.count(),
    ]);
    if (beforeCounts.some((count) => count !== 0)) {
      throw Object.assign(new Error("Target database contains existing BMW-GYM records."), {
        code: "TARGET_NOT_EMPTY",
      });
    }

    await prisma.$transaction(async (transaction) => {
      for (const gym of documents.gyms) {
        await transaction.gym.create({ data: mapGym(gym) });
      }
      for (const user of documents.users) {
        await transaction.user.create({ data: mapUser(user) });
      }
      for (const member of documents.members) {
        await transaction.member.create({ data: mapMember(member) });
      }

      const [gyms, users, members] = await Promise.all([
        transaction.gym.findMany({
          select: {
            id: true,
            gymName: true,
            slug: true,
            email: true,
            phone: true,
            timezone: true,
            status: true,
            logo: true,
            createdBy: true,
            address: true,
            websiteSettings: true,
            createdAt: true,
            updatedAt: true,
            mongoVersion: true,
          },
        }),
        transaction.user.findMany({
          select: {
            id: true,
            gymId: true,
            name: true,
            email: true,
            phone: true,
            passwordHash: true,
            role: true,
            permissions: true,
            status: true,
            lastLoginAt: true,
            createdAt: true,
            updatedAt: true,
            mongoVersion: true,
          },
        }),
        transaction.member.findMany({
          select: {
            id: true,
            gymId: true,
            userId: true,
            memberCode: true,
            dateOfBirth: true,
            gender: true,
            address: true,
            emergencyContact: true,
            joiningDate: true,
            notes: true,
            status: true,
            createdAt: true,
            updatedAt: true,
            mongoVersion: true,
          },
        }),
      ]);
      const sourceUsersById = new Map(
        documents.users.map((user) => [getId(user._id), user])
      );
      const targetUsersById = new Map(users.map((user) => [user.id, user]));
      const sourceMembersById = new Map(
        documents.members.map((member) => [getId(member._id), member])
      );
      const schemaConstraints = await inspectTargetConstraints(transaction);
      const checks = {
        uniqueConstraintsMatch: schemaConstraints.uniqueIndexesMatch,
        foreignKeysMatch: schemaConstraints.foreignKeysMatch,
        countsMatch:
          gyms.length === documents.gyms.length &&
          users.length === documents.users.length &&
          members.length === documents.members.length,
        idsMatch:
          sameIds(documents.gyms, gyms) &&
          sameIds(documents.users, users) &&
          sameIds(documents.members, members),
        hashesMatch: users.every((user) =>
          sourceUsersById.get(user.id)?.passwordHash === user.passwordHash
        ),
        mappedFieldsMatch:
          gyms.every((gym) => {
            const source = documents.gyms.find((record) => getId(record._id) === gym.id);
            return source.gymName === gym.gymName &&
              source.slug === gym.slug &&
              (source.email ?? null) === gym.email &&
              (source.phone ?? null) === gym.phone &&
              source.timezone === gym.timezone &&
              source.status === gym.status &&
              source.logo === gym.logo &&
              (source.createdBy == null ? null : getId(source.createdBy)) === gym.createdBy;
          }) &&
          users.every((user) => {
            const source = sourceUsersById.get(user.id);
            return source.name === user.name &&
              source.email === user.email &&
              (source.phone ?? null) === user.phone &&
              source.role === user.role &&
              JSON.stringify(source.permissions) === JSON.stringify(user.permissions) &&
              source.status === user.status &&
              (source.lastLoginAt ?? null)?.getTime() ===
                (user.lastLoginAt ?? null)?.getTime();
          }) &&
          members.every((member) => {
            const source = sourceMembersById.get(member.id);
            return source.memberCode === member.memberCode &&
              (source.dateOfBirth ?? null)?.getTime() ===
                (member.dateOfBirth ?? null)?.getTime() &&
              source.gender === member.gender &&
              source.joiningDate.getTime() === member.joiningDate.getTime() &&
              source.notes === member.notes &&
              source.status === member.status;
          }),
        jsonFieldsMatch:
          gyms.every((gym) => {
            const source = documents.gyms.find((record) => getId(record._id) === gym.id);
            return JSON.stringify(canonicalJson(expectedJsonField(
              source, "address", { country: "India" }
            ))) === JSON.stringify(canonicalJson(gym.address)) &&
              JSON.stringify(canonicalJson(expectedJsonField(
                source, "websiteSettings", {
                  primaryColor: "#198754",
                  description: "",
                }
              ))) === JSON.stringify(canonicalJson(gym.websiteSettings));
          }) &&
          members.every((member) => {
            const source = sourceMembersById.get(member.id);
            return JSON.stringify(canonicalJson(expectedJsonField(
              source, "address", {
                street: "",
                city: "",
                state: "",
                postalCode: "",
                country: "India",
              }
            ))) === JSON.stringify(canonicalJson(member.address)) &&
              JSON.stringify(canonicalJson(expectedJsonField(
                source, "emergencyContact", {
                  name: "",
                  phone: "",
                  relationship: "",
                }
              ))) === JSON.stringify(canonicalJson(member.emergencyContact));
          }),
        timestampsMatch:
          gyms.every((gym) => {
            const source = documents.gyms.find((record) => getId(record._id) === gym.id);
            return datesMatch(source.createdAt, gym.createdAt) &&
              datesMatch(source.updatedAt, gym.updatedAt);
          }) &&
          users.every((user) => {
            const source = sourceUsersById.get(user.id);
            return datesMatch(source.createdAt, user.createdAt) &&
              datesMatch(source.updatedAt, user.updatedAt);
          }) &&
          members.every((member) => {
            const source = sourceMembersById.get(member.id);
            return datesMatch(source.createdAt, member.createdAt) &&
              datesMatch(source.updatedAt, member.updatedAt);
          }),
        versionKeysMatch:
          gyms.every((gym) =>
            (documents.gyms.find((record) => getId(record._id) === gym.id).__v ?? null) ===
            gym.mongoVersion
          ) &&
          users.every((user) =>
            (sourceUsersById.get(user.id).__v ?? null) === user.mongoVersion
          ) &&
          members.every((member) =>
            (sourceMembersById.get(member.id).__v ?? null) === member.mongoVersion
          ),
        tenantRelationsMatch: members.every((member) => {
          const targetUser = targetUsersById.get(member.userId);
          return targetUser && targetUser.gymId === member.gymId;
        }),
      };
      report.verification = checks;
      if (Object.values(checks).some((passed) => !passed)) {
        throw Object.assign(new Error("Post-import reconciliation failed."), {
          code: "TARGET_RECONCILIATION_FAILED",
        });
      }
    }, { maxWait: 10000, timeout: 60000 });

    report.importedCounts = {
      gyms: documents.gyms.length,
      users: documents.users.length,
      members: documents.members.length,
    };
    report.importStatus = "verified";
  } catch (error) {
    report.importStatus = "failed";
    throw Object.assign(new Error("Target import did not complete successfully."), {
      code: error.code || error.errorCode || "TARGET_IMPORT_FAILED",
    });
  } finally {
    if (prisma) {
      try {
        await prisma.$disconnect();
      } catch {
        report.errors.push({
          collection: null,
          id: null,
          field: null,
          code: "TARGET_CLIENT_CLEANUP_FAILED",
        });
        report.importStatus = "failed";
      }
    }
  }
}

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill();
  await new Promise((resolve) => {
    const timeout = setTimeout(resolve, 5000);
    child.once("close", () => {
      clearTimeout(timeout);
      resolve();
    });
  });
}

async function main() {
  const options = parseArgs(process.argv);
  if (options.help) {
    showHelp();
    return;
  }
  if (!options.backup || !options.mongod || !options.mongorestore) {
    showHelp();
    throw new Error("Backup and isolated MongoDB tool paths are required.");
  }

  const backupPath = path.resolve(options.backup);
  if (!fs.statSync(backupPath).isFile()) {
    throw new Error("Backup path must point to a file.");
  }
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(backupPath)) {
    hash.update(chunk);
  }
  const actualHash = hash.digest("hex");
  if (actualHash !== EXPECTED_ARCHIVE_SHA256) {
    throw Object.assign(new Error("Backup SHA-256 does not match the verified archive."), {
      code: "BACKUP_HASH_MISMATCH",
    });
  }
  if (!fs.existsSync(path.resolve(options.mongorestore))) {
    throw Object.assign(new Error("MongoDB restore tool does not exist."), {
      code: "MONGODB_TOOL_NOT_FOUND",
    });
  }

  const reportPath = path.resolve(options.report || path.join(
    __dirname,
    "..",
    "..",
    "migration-reports",
    `preflight-${new Date().toISOString().replace(/[:.]/g, "-")}.json`
  ));
  const report = {
    mode: options.apply ? "apply" : "dry-run",
    completed: false,
    generatedAt: new Date().toISOString(),
    archive: {
      fileName: path.basename(backupPath),
      sha256: actualHash,
    },
    isolatedMongoVersion: null,
    sourceCounts: {},
    importedCounts: { gyms: 0, users: 0, members: 0 },
    importStatus: "not_requested",
    targetProject: null,
    existingPublicTables: [],
    skippedCounts: { gyms: 0, users: 0, members: 0 },
    extraFields: { gyms: [], users: [], members: [] },
    jsonDefaultCoverage: Object.fromEntries(
      Object.entries(JSON_DEFAULTS).map(([field, keys]) => [
        field,
        {
          documentsSeen: 0,
          absentDocuments: 0,
          explicitNullDocuments: 0,
          presentObjects: 0,
          missingKeys: Object.fromEntries(keys.map((key) => [key, 0])),
          explicitNullKeys: Object.fromEntries(keys.map((key) => [key, 0])),
        },
      ])
    ),
    unexpectedCollections: [],
    errors: [],
    warnings: [],
  };
  const extraFields = Object.fromEntries(
    Object.keys(COLLECTIONS).map((collection) => [collection, new Set()])
  );
  const documents = { gyms: [], users: [], members: [] };
  const port = await findFreePort();
  report.isolatedMongoPort = port;
  const mongoVersion = await getVersion(path.resolve(options.mongod));
  report.isolatedMongoVersion = mongoVersion;
  if (!mongoVersion.startsWith("8.0.")) {
    report.warnings.push({
      code: "MONGODB_VERSION_DIFFERS_FROM_ARCHIVE_SOURCE",
      expectedMajorMinor: "8.0",
      actual: mongoVersion,
    });
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "bmw-gym-preflight-"));
  const dataDir = path.join(tempDir, "data");
  let mongod = null;
  let mongoClient = null;
  let serverStartupError = null;
  let serverExitCode = null;

  let stage = "START_ISOLATED_MONGODB";
  try {
    fs.mkdirSync(dataDir);
    mongod = spawn(path.resolve(options.mongod), [
      "--dbpath", dataDir,
      "--bind_ip", "127.0.0.1",
      "--port", String(port),
      "--noauth",
      "--quiet",
      "--logpath", path.join(tempDir, "mongod.log"),
      "--logappend",
    ], { windowsHide: true });
    mongod.on("error", (error) => {
      serverStartupError = error;
    });
    mongod.on("close", (code) => {
      serverExitCode = code;
    });
    mongoClient = new mongoose.mongo.MongoClient(
      `mongodb://127.0.0.1:${port}/?directConnection=true`,
      { serverSelectionTimeoutMS: 1000 }
    );
    await waitForMongoPort(port, mongod, () => serverStartupError);
    await waitForMongo(mongoClient, mongod, () => serverStartupError, report);
    stage = "RESTORE_ARCHIVE";
    const restoreOutput = await runProcess(path.resolve(options.mongorestore), [
      `--uri=mongodb://127.0.0.1:${port}/?directConnection=true`,
      `--archive=${backupPath}`,
      "--gzip",
      "--noIndexRestore",
    ]);
    if (/unsupported.*(version|compatibility)|not supported/i.test(restoreOutput)) {
      report.warnings.push({ code: "RESTORE_TOOL_WARNING" });
    }

    const databaseList = await mongoClient.db("admin").admin()
      .listDatabases({ nameOnly: true });
    const sourceDatabases = databaseList.databases
      .map((database) => database.name)
      .filter((name) => !["admin", "config", "local"].includes(name));
    if (sourceDatabases.length !== 1) {
      throw Object.assign(new Error("Backup must contain exactly one application database."), {
        code: "UNEXPECTED_DATABASE_COUNT",
      });
    }
    report.sourceDatabase = sourceDatabases[0];
    const sourceDb = mongoClient.db(sourceDatabases[0]);
    const collections = await sourceDb.listCollections({}, { nameOnly: true }).toArray();
    for (const { name } of collections) {
      const count = await sourceDb.collection(name).countDocuments();
      report.sourceCounts[name] = count;
      if (!Object.prototype.hasOwnProperty.call(COLLECTIONS, name)) {
        report.unexpectedCollections.push(name);
        report.errors.push({
          collection: name,
          id: null,
          field: null,
          code: "UNEXPECTED_COLLECTION",
        });
        continue;
      }
      documents[name] = await sourceDb.collection(name).find({}).toArray();
      for (const document of documents[name]) {
        validateRecord(report, extraFields, name, document);
      }
    }
    for (const collection of Object.keys(COLLECTIONS)) {
      report.sourceCounts[collection] = report.sourceCounts[collection] || 0;
    }
    report.passwordHashFormats = {
      userDocuments: documents.users.length,
      validBcryptFormats: documents.users.filter((user) =>
        typeof user.passwordHash === "string" && BCRYPT_HASH.test(user.passwordHash)
      ).length,
    };
    checkDuplicates(report, documents);
    for (const collection of Object.keys(COLLECTIONS)) {
      const invalidIds = new Set(
        report.errors
          .filter((error) => error.collection === collection)
          .map((error) => error.id)
      );
      report.skippedCounts[collection] = documents[collection]
        .filter((document) => invalidIds.has(getId(document._id))).length;
      report.extraFields[collection] = Array.from(extraFields[collection]).sort();
      for (const field of report.extraFields[collection]) {
        report.errors.push({
          collection,
          id: null,
          field,
          code: "UNMAPPED_SOURCE_FIELD",
        });
      }
    }
    report.unexpectedCollections.sort();
    report.completed = true;
    if (options.apply) {
      if (report.errors.length > 0) {
        throw Object.assign(new Error("Source preflight contains unresolved errors."), {
          code: "SOURCE_VALIDATION_FAILED",
        });
      }
      stage = "IMPORT_TO_TARGET";
      await importToTarget(options, documents, report);
    }
  } catch (error) {
    report.errors.push({
      collection: null,
      id: null,
      field: null,
      code: error.code || stage,
    });
    if (serverExitCode !== null) {
      report.isolatedMongoExitCode = serverExitCode;
    }
    const logPath = path.join(tempDir, "mongod.log");
    if (fs.existsSync(logPath)) {
      report.isolatedMongoListening = /"msg":"Listening on"/.test(
        fs.readFileSync(logPath, "utf8")
      );
    }
    process.exitCode = 1;
  } finally {
    if (mongoClient) {
      try {
        await mongoClient.close();
      } catch {
        report.errors.push({
          collection: null,
          id: null,
          field: null,
          code: "MONGODB_CLIENT_CLEANUP_FAILED",
        });
      }
    }
    await stopChild(mongod);
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      report.errors.push({
        collection: null,
        id: null,
        field: null,
        code: "TEMP_DIRECTORY_CLEANUP_FAILED",
      });
    }
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, {
      encoding: "utf8",
      flag: "wx",
    });
    console.log(`Preflight report written: ${reportPath}`);
    console.log(`Source documents: ${JSON.stringify(report.sourceCounts)}`);
    console.log(`Report errors: ${report.errors.length}`);
  }

  if (report.errors.length > 0) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.code || "PREFLIGHT_FAILED");
    process.exitCode = 1;
  });
}

module.exports = {
  checkTargetConstraints,
  checkDuplicates,
  getTargetDatabaseConfig,
  mapMember,
  mapUser,
  validateRecord,
};
