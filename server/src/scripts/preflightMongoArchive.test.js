const test = require("node:test");
const assert = require("node:assert/strict");
const { Prisma } = require("../../generated/prisma");
const {
  checkDuplicates,
  checkTargetConstraints,
  getTargetDatabaseConfig,
  mapMember,
  mapUser,
  validateRecord,
} = require("./preflightMongoArchive");

function createReport() {
  return {
    errors: [],
    warnings: [],
    jsonDefaultCoverage: {
      "gyms.address": {
        documentsSeen: 0,
        absentDocuments: 0,
        explicitNullDocuments: 0,
        presentObjects: 0,
        missingKeys: { country: 0 },
        explicitNullKeys: { country: 0 },
      },
      "gyms.websiteSettings": {
        documentsSeen: 0,
        absentDocuments: 0,
        explicitNullDocuments: 0,
        presentObjects: 0,
        missingKeys: { primaryColor: 0, description: 0 },
        explicitNullKeys: { primaryColor: 0, description: 0 },
      },
      "members.address": {
        documentsSeen: 0,
        absentDocuments: 0,
        explicitNullDocuments: 0,
        presentObjects: 0,
        missingKeys: { street: 0, city: 0, state: 0, postalCode: 0, country: 0 },
        explicitNullKeys: { street: 0, city: 0, state: 0, postalCode: 0, country: 0 },
      },
      "members.emergencyContact": {
        documentsSeen: 0,
        absentDocuments: 0,
        explicitNullDocuments: 0,
        presentObjects: 0,
        missingKeys: { name: 0, phone: 0, relationship: 0 },
        explicitNullKeys: { name: 0, phone: 0, relationship: 0 },
      },
    },
  };
}

test("reports tenant mismatches and normalized per-gym email duplicates", () => {
  const report = createReport();
  const gymId = "a".repeat(24);
  const otherGymId = "b".repeat(24);
  const userId = "c".repeat(24);
  const documents = {
    gyms: [{ _id: gymId }],
    users: [
      { _id: userId, gymId, email: "member@example.test" },
      { _id: "d".repeat(24), gymId, email: " MEMBER@example.test " },
    ],
    members: [{
      _id: "e".repeat(24),
      gymId: otherGymId,
      userId,
    }],
  };

  checkDuplicates(report, documents);

  assert.ok(report.errors.some((error) => error.code === "DUPLICATE_CONSTRAINT"));
  assert.ok(report.errors.some((error) => error.code === "CROSS_GYM_USER_REFERENCE"));
});

test("reports invalid enums and unknown source fields without copying values", () => {
  const report = createReport();
  const extraFields = {
    gyms: new Set(),
    users: new Set(),
    members: new Set(),
  };
  const document = {
    _id: "a".repeat(24),
    gymId: "b".repeat(24),
    userId: "c".repeat(24),
    memberCode: "M-1",
    dateOfBirth: null,
    gender: "undocumented",
    address: null,
    emergencyContact: null,
    joiningDate: new Date("2024-01-01T00:00:00Z"),
    notes: "",
    status: "active",
    createdAt: new Date("2024-01-01T00:00:00Z"),
    updatedAt: new Date("2024-01-01T00:00:00Z"),
    unmodeledValue: "must not appear in reports",
  };

  validateRecord(report, extraFields, "members", document);

  assert.ok(report.errors.some((error) =>
    error.collection === "members" &&
    error.field === "gender" &&
    error.code === "INVALID_ENUM"
  ));
  assert.deepEqual(Array.from(extraFields.members), ["unmodeledValue"]);
  assert.equal(JSON.stringify(report).includes("must not appear in reports"), false);
});

test("requires explicit BMW-GYM-India confirmation and the exact approved project reference", () => {
  const previousDatabaseUrl = process.env.DATABASE_URL;
  const previousDirectUrl = process.env.DIRECT_URL;
  try {
    process.env.DATABASE_URL =
      "postgresql://postgres:local-test-value@db.vcnhlkvppwdlhawyrsly.supabase.co:5432/postgres";
    process.env.DIRECT_URL =
      "postgresql://postgres:local-test-value@db.vcnhlkvppwdlhawyrsly.supabase.co:5432/postgres";
    assert.throws(
      () => getTargetDatabaseConfig({}),
      { code: "TARGET_CONFIRMATION_REQUIRED" }
    );
    const target = getTargetDatabaseConfig({ confirmTarget: "BMW-GYM-India" });
    assert.equal(target.projectName, "BMW-GYM-India");
    assert.equal(target.projectRef, "vcnhlkvppwdlhawyrsly");
    assert.equal(target.migrationUrl, process.env.DIRECT_URL);

    process.env.DATABASE_URL =
      "postgresql://postgres:local-test-value@db.another-project.supabase.co:5432/postgres";
    assert.throws(
      () => getTargetDatabaseConfig({ confirmTarget: "BMW-GYM-India" }),
      { code: "DATABASE_PROJECT_REF_MISMATCH" }
    );

    process.env.DATABASE_URL =
      "postgresql://postgres:local-test-value@db.vcnhlkvppwdlhawyrsly.supabase.co:5432/postgres";
    process.env.DIRECT_URL =
      "postgresql://postgres:local-test-value@db.otherref.supabase.co:5432/postgres";
    assert.throws(
      () => getTargetDatabaseConfig({ confirmTarget: "BMW-GYM-India" }),
      { code: "DATABASE_PROJECT_REF_MISMATCH" }
    );
  } finally {
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
    if (previousDirectUrl === undefined) delete process.env.DIRECT_URL;
    else process.env.DIRECT_URL = previousDirectUrl;
  }
});

test("checks required unique indexes and tenant-safe foreign keys", () => {
  const indexes = [
    "Gym_slug_key",
    "User_gymId_email_key",
    "User_gymId_id_key",
    "Member_gymId_userId_key",
    "Member_gymId_memberCode_key",
  ].map((name) => ({ name, isUnique: true }));
  const foreignKeys = [
    {
      name: "User_gymId_fkey",
      sourceTable: "User",
      sourceColumns: ["gymId"],
      targetTable: "Gym",
      targetColumns: ["id"],
      validated: true,
      deleteAction: "r",
      updateAction: "c",
    },
    {
      name: "Member_gymId_fkey",
      sourceTable: "Member",
      sourceColumns: ["gymId"],
      targetTable: "Gym",
      targetColumns: ["id"],
      validated: true,
      deleteAction: "r",
      updateAction: "c",
    },
    {
      name: "Member_gymId_userId_fkey",
      sourceTable: "Member",
      sourceColumns: ["gymId", "userId"],
      targetTable: "User",
      targetColumns: ["gymId", "id"],
      validated: true,
      deleteAction: "r",
      updateAction: "c",
    },
  ];

  assert.equal(checkTargetConstraints(indexes, foreignKeys).uniqueIndexesMatch, true);
  assert.equal(checkTargetConstraints(indexes, foreignKeys).foreignKeysMatch, true);
  assert.equal(checkTargetConstraints(indexes.slice(1), foreignKeys).uniqueIndexesMatch, false);
  assert.equal(checkTargetConstraints(
    indexes,
    foreignKeys.map((foreignKey) => foreignKey.name === "Member_gymId_userId_fkey"
      ? { ...foreignKey, sourceColumns: ["userId"] }
      : foreignKey)
  ).foreignKeysMatch, false);
});

test("maps original user hashes and fills only absent nested defaults", () => {
  const passwordHash = `$2b$12$${"a".repeat(53)}`;
  const user = mapUser({
    _id: "a".repeat(24),
    gymId: "b".repeat(24),
    name: "Member",
    email: "member@example.test",
    passwordHash,
    role: "GYM_MEMBER",
    permissions: [],
    status: "active",
    createdAt: new Date("2024-01-01T00:00:00Z"),
    updatedAt: new Date("2024-01-02T00:00:00Z"),
  });
  const member = mapMember({
    _id: "c".repeat(24),
    gymId: "b".repeat(24),
    userId: "a".repeat(24),
    memberCode: "M-1",
    gender: "prefer_not_to_say",
    address: { city: "Test" },
    emergencyContact: null,
    joiningDate: new Date("2024-01-03T00:00:00Z"),
    notes: "",
    status: "active",
    createdAt: new Date("2024-01-03T00:00:00Z"),
    updatedAt: new Date("2024-01-03T00:00:00Z"),
  });

  assert.equal(user.passwordHash === passwordHash, true);
  assert.equal(user.id, "a".repeat(24));
  assert.deepEqual(member.address, {
    street: "",
    city: "Test",
    state: "",
    postalCode: "",
    country: "India",
  });
  assert.equal(member.emergencyContact === Prisma.DbNull, true);
});
