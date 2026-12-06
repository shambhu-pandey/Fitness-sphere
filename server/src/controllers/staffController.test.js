const assert = require("node:assert/strict");
const test = require("node:test");
const bcrypt = require("bcryptjs");
const { prisma } = require("../config/prisma");
const { createStaff, getStaff } = require("./staffController");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");

const gymId = "aaaaaaaaaaaaaaaaaaaaaaaa";

test("staff creation validates permissions, hashes passwords, and uses the resolved gym", async (t) => {
  let createArgs;
  stubMethod(t, prisma.user, "findUnique", async () => null);
  stubMethod(t, prisma.user, "create", async (args) => {
    createArgs = args;
    return {
      id: args.data.id,
      name: args.data.name,
      email: args.data.email,
      role: args.data.role,
      permissions: args.data.permissions,
    };
  });

  const res = createResponse();
  await createStaff({
    gym: { id: gymId },
    body: {
      gymId: "bbbbbbbbbbbbbbbbbbbbbbbb",
      name: "  Staff User ",
      email: " STAFF@example.test ",
      password: "test-password-long",
      permissions: ["members:view"],
    },
  }, res, (error) => {
    throw error;
  });

  assert.equal(res.statusCode, 201);
  assert.equal(createArgs.data.gymId, gymId);
  assert.equal(createArgs.data.email, "staff@example.test");
  assert.equal(createArgs.data.role, "GYM_STAFF");
  assert.match(createArgs.data.id, /^[0-9a-f]{24}$/);
  assert.equal(await bcrypt.compare("test-password-long", createArgs.data.passwordHash), true);
  assert.equal("passwordHash" in res.body.staff, false);
});

test("staff listing is gym-scoped and preserves document identifiers", async (t) => {
  let query;
  stubMethod(t, prisma.user, "findMany", async (args) => {
    query = args;
    return [{
      id: "cccccccccccccccccccccccc",
      name: "Test Staff",
      email: "staff@example.test",
      permissions: ["members:view"],
      status: "active",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    }];
  });

  const res = createResponse();
  await getStaff({ gym: { id: gymId } }, res, (error) => {
    throw error;
  });

  assert.equal(query.where.gymId, gymId);
  assert.equal(query.where.role, "GYM_STAFF");
  assert.equal(res.body.staff[0]._id, "cccccccccccccccccccccccc");
  assert.equal("passwordHash" in res.body.staff[0], false);
});
