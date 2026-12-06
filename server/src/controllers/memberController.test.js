const assert = require("node:assert/strict");
const test = require("node:test");
const bcrypt = require("bcryptjs");
const { prisma } = require("../config/prisma");
const {
  createMember,
  deactivateMember,
  getMemberById,
  getMembers,
  updateMember,
} = require("./memberController");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");

const gymId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const userId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const memberId = "cccccccccccccccccccccccc";

test("member creation uses the authorized gym, creates both records transactionally, and preserves defaults", async (t) => {
  let userData;
  let memberData;
  stubMethod(t, prisma.user, "findUnique", async () => null);
  stubMethod(t, prisma, "$transaction", async (callback) =>
    callback({
      user: {
        create: async ({ data }) => {
          userData = data;
          return { id: userId };
        },
      },
      member: {
        create: async ({ data }) => {
          memberData = data;
          return {
            id: memberId,
            memberCode: data.memberCode,
            status: data.status,
            joiningDate: new Date("2026-01-01T00:00:00.000Z"),
          };
        },
      },
    })
  );

  const res = createResponse();
  await createMember({
    gym: { id: gymId },
    body: {
      gymId: "dddddddddddddddddddddddd",
      name: "Test Member",
      email: " MEMBER@example.test ",
      phone: "12345678901",
      password: "test-password-long",
      address: { city: "Sasaram" },
    },
  }, res, (error) => {
    throw error;
  });

  assert.equal(res.statusCode, 201);
  assert.equal(userData.gymId, gymId);
  assert.equal(userData.email, "member@example.test");
  assert.match(userData.id, /^[0-9a-f]{24}$/);
  assert.equal(await bcrypt.compare("test-password-long", userData.passwordHash), true);
  assert.equal(memberData.gymId, gymId);
  assert.equal(memberData.userId, userId);
  assert.match(memberData.id, /^[0-9a-f]{24}$/);
  assert.deepEqual(memberData.address, {
    street: "",
    city: "Sasaram",
    state: "",
    postalCode: "",
    country: "India",
  });
  assert.equal("passwordHash" in res.body.member, false);
});

test("member list searches and counts only the resolved gym and preserves populated response shape", async (t) => {
  let userFindManyCalls = 0;
  let memberQuery;
  let countQuery;
  stubMethod(t, prisma.user, "findMany", async () => {
    userFindManyCalls += 1;
    return [{ id: userId }];
  });
  stubMethod(t, prisma.member, "findMany", async (args) => {
    memberQuery = args;
    return [{
      id: memberId,
      gymId,
      userId,
      memberCode: "BMW-12345678",
      status: "active",
      user: {
        id: userId,
        name: "Test Member",
        email: "member@example.test",
        phone: "12345678901",
        status: "active",
        passwordHash: "must-not-serialize",
      },
    }];
  });
  stubMethod(t, prisma.member, "count", async (args) => {
    countQuery = args;
    return 1;
  });

  const res = createResponse();
  await getMembers({
    gym: { id: gymId },
    query: { page: "1", limit: "10", search: "MEMBER", status: "active" },
  }, res, (error) => {
    throw error;
  });

  assert.equal(userFindManyCalls, 0);
  assert.equal(memberQuery.where.gymId, gymId);
  assert.equal(memberQuery.where.user.is.gymId, gymId);
  assert.equal(memberQuery.where.user.is.role, "GYM_MEMBER");
  assert.equal(memberQuery.where.user.is.OR.length, 3);
  assert.deepEqual(countQuery.where, memberQuery.where);
  assert.equal(memberQuery.take, 10);
  assert.equal(res.body.total, 1);
  assert.equal(res.body.members[0]._id, memberId);
  assert.equal(res.body.members[0].userId._id, userId);
  assert.equal("passwordHash" in res.body.members[0].userId, false);
});

test("member detail rejects invalid IDs and scopes valid lookups by gym", async (t) => {
  let query;
  stubMethod(t, prisma.member, "findFirst", async (args) => {
    query = args;
    return null;
  });

  const invalidResponse = createResponse();
  await getMemberById(
    { params: { id: "not-an-id" }, gym: { id: gymId } },
    invalidResponse,
    (error) => {
      throw error;
    }
  );
  assert.equal(invalidResponse.statusCode, 400);
  assert.equal(query, undefined);

  const response = createResponse();
  await getMemberById(
    { params: { id: memberId.toUpperCase() }, gym: { id: "dddddddddddddddddddddddd" } },
    response,
    (error) => {
      throw error;
    }
  );
  assert.equal(query.where.id, memberId);
  assert.equal(query.where.gymId, "dddddddddddddddddddddddd");
  assert.equal(response.statusCode, 404);
});

test("member update scopes linked account and profile changes in one transaction", async (t) => {
  const otherGymId = "dddddddddddddddddddddddd";
  let userUpdateArgs;
  let memberUpdateArgs;
  stubMethod(t, prisma.member, "findFirst", async () => ({ id: memberId, userId }));
  stubMethod(t, prisma.user, "findFirst", async () => null);
  stubMethod(t, prisma, "$transaction", async (callback) =>
    callback({
      user: {
        updateMany: async (args) => {
          userUpdateArgs = args;
          return { count: 1 };
        },
      },
      member: {
        updateMany: async (args) => {
          memberUpdateArgs = args;
          return { count: 1 };
        },
        findFirst: async () => ({
          id: memberId,
          gymId: otherGymId,
          userId,
          gender: "male",
          user: {
            id: userId,
            name: "Updated Member",
            email: "updated@example.test",
            phone: "12345678901",
            status: "active",
          },
        }),
      },
    })
  );

  const res = createResponse();
  await updateMember({
    params: { id: memberId },
    gym: { id: otherGymId },
    body: { name: "Updated Member", email: "UPDATED@example.test", gender: "male" },
  }, res, (error) => {
    throw error;
  });

  assert.equal(res.statusCode, 200);
  assert.equal(userUpdateArgs.where.gymId, otherGymId);
  assert.equal(userUpdateArgs.where.id, userId);
  assert.equal(userUpdateArgs.data.email, "updated@example.test");
  assert.equal(memberUpdateArgs.where.gymId, otherGymId);
  assert.equal(memberUpdateArgs.data.gender, "male");
  assert.equal(res.body.member.userId.email, "updated@example.test");
});

test("member deactivation updates only records belonging to the resolved gym", async (t) => {
  const otherGymId = "dddddddddddddddddddddddd";
  let memberUpdateArgs;
  let userUpdateArgs;
  stubMethod(t, prisma, "$transaction", async (callback) =>
    callback({
      member: {
        findFirst: async (args) => {
          assert.equal(args.where.gymId, otherGymId);
          return { id: memberId, userId };
        },
        updateMany: async (args) => {
          memberUpdateArgs = args;
          return { count: 1 };
        },
      },
      user: {
        updateMany: async (args) => {
          userUpdateArgs = args;
          return { count: 1 };
        },
      },
    })
  );

  const res = createResponse();
  await deactivateMember({
    params: { id: memberId },
    gym: { id: otherGymId },
  }, res, (error) => {
    throw error;
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(memberUpdateArgs.where, { id: memberId, gymId: otherGymId });
  assert.equal(memberUpdateArgs.data.status, "inactive");
  assert.equal(userUpdateArgs.where.gymId, otherGymId);
  assert.equal(userUpdateArgs.where.id, userId);
  assert.equal(userUpdateArgs.data.status, "inactive");
});
