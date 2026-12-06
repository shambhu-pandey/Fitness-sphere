const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { stubMethod } = require("../tests/runtimeTestUtils");
const { runWithPerformanceContext } = require("./requestPerformanceContext");

test("Prisma delegate calls are counted in request context, including interactive transactions", async (t) => {
  stubMethod(t, prisma.gym, "findMany", async () => []);
  stubMethod(t, prisma, "$transaction", async (callback) => callback({ gym: { findMany: async () => [] } }));

  const context = { dbQueryCount: 0 };
  await runWithPerformanceContext(context, async () => {
    await prisma.gym.findMany();
    await prisma.$transaction((tx) => tx.gym.findMany());
  });

  assert.equal(context.dbQueryCount, 2);
});
