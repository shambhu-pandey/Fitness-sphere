const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const {
  createEnquiry,
  listEnquiryAssignees,
  listEnquiries,
  updateEnquiry,
} = require("./enquiryController");

const gymId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const enquiryId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const userId = "cccccccccccccccccccccccc";

const createRequest = (overrides = {}) => ({
  gym: { id: gymId },
  user: { id: userId, role: "GYM_OWNER", permissions: [] },
  body: {},
  params: {},
  query: {},
  ...overrides,
});

const throwNext = (error) => {
  if (error) throw error;
};

test("enquiry listing applies gym, status, search, pagination, and global status totals", async (t) => {
  let listArgs;
  let countArgs;
  let summaryArgs;
  stubMethod(t, prisma.enquiry, "findMany", async (args) => {
    listArgs = args;
    return [{ id: enquiryId, name: "Ana" }];
  });
  stubMethod(t, prisma.enquiry, "count", async (args) => {
    countArgs = args;
    return 1;
  });
  stubMethod(t, prisma.enquiry, "groupBy", async (args) => {
    summaryArgs = args;
    return [
      { status: "new", _count: { _all: 4 } },
      { status: "converted", _count: { _all: 2 } },
    ];
  });

  const res = createResponse();
  await listEnquiries(createRequest({
    query: { page: "2", limit: "5", status: "new", search: " Ana " },
  }), res, throwNext);

  assert.equal(res.statusCode, 200);
  assert.equal(listArgs.where.gymId, gymId);
  assert.equal(listArgs.where.status, "new");
  assert.equal(listArgs.where.OR[0].name.contains, "Ana");
  assert.equal(listArgs.skip, 5);
  assert.equal(countArgs.where.gymId, gymId);
  assert.deepEqual(summaryArgs.where, { gymId });
  assert.deepEqual(res.body.summary, {
    total: 6,
    new: 4,
    contacted: 0,
    converted: 2,
    lost: 0,
  });
});

test("enquiry assignee list returns only active owners and staff in the resolved gym", async (t) => {
  let query;
  stubMethod(t, prisma.user, "findMany", async (args) => {
    query = args;
    return [{ id: userId, name: "Gym Owner", role: "GYM_OWNER" }];
  });

  const res = createResponse();
  await listEnquiryAssignees(createRequest(), res, throwNext);
  assert.equal(res.statusCode, 200);
  assert.equal(query.where.gymId, gymId);
  assert.deepEqual(query.where.role, { in: ["GYM_OWNER", "GYM_STAFF"] });
  assert.equal(query.where.status, "active");
  assert.deepEqual(res.body.assignees, [
    { id: userId, name: "Gym Owner", role: "GYM_OWNER" },
  ]);
});

test("enquiry creation rejects tenant-supplied data and uses the resolved gym", async (t) => {
  let createArgs;
  stubMethod(t, prisma.enquiry, "create", async (args) => {
    createArgs = args;
    return { id: args.data.id, ...args.data };
  });

  const invalidRes = createResponse();
  await createEnquiry(createRequest({
    body: { name: "Ana", phone: "1234567", gymId: "dddddddddddddddddddddddd" },
  }), invalidRes, throwNext);
  assert.equal(invalidRes.statusCode, 400);
  assert.equal(createArgs, undefined);

  const res = createResponse();
  await createEnquiry(createRequest({
    body: {
      name: " Ana ",
      phone: " 1234567 ",
      email: " ANA@EXAMPLE.COM ",
      message: "  Wants an evening plan  ",
      source: "website",
    },
  }), res, throwNext);

  assert.equal(res.statusCode, 201);
  assert.equal(createArgs.data.gymId, gymId);
  assert.equal(createArgs.data.name, "Ana");
  assert.equal(createArgs.data.phone, "1234567");
  assert.equal(createArgs.data.email, "ana@example.com");
  assert.equal(createArgs.data.message, "Wants an evening plan");
  assert.equal(createArgs.data.assignedTo, null);
});

test("enquiry update is tenant-scoped and rejects unknown assignees", async (t) => {
  let updateArgs;
  stubMethod(t, prisma.user, "findFirst", async (args) => {
    assert.equal(args.where.gymId, gymId);
    return null;
  });
  stubMethod(t, prisma.enquiry, "updateMany", async (args) => {
    updateArgs = args;
    return { count: 1 };
  });
  stubMethod(t, prisma.enquiry, "findFirst", async () => ({
    id: enquiryId,
    gymId,
    status: "contacted",
  }));

  const invalidAssignee = createResponse();
  await updateEnquiry(createRequest({
    params: { id: enquiryId },
    body: { assignedTo: "dddddddddddddddddddddddd" },
  }), invalidAssignee, throwNext);
  assert.equal(invalidAssignee.statusCode, 400);
  assert.equal(updateArgs, undefined);

  const res = createResponse();
  await updateEnquiry(createRequest({
    params: { id: enquiryId },
    body: { status: "contacted" },
  }), res, throwNext);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(updateArgs.where, { id: enquiryId, gymId });
  assert.deepEqual(updateArgs.data, { status: "contacted" });
});

test("enquiry update returns not found for a record outside the resolved gym", async (t) => {
  stubMethod(t, prisma.enquiry, "updateMany", async (args) => {
    assert.deepEqual(args.where, { id: enquiryId, gymId });
    return { count: 0 };
  });
  stubMethod(t, prisma.enquiry, "findFirst", async () => {
    assert.fail("Must not fetch a record when the scoped update fails");
  });

  const res = createResponse();
  await updateEnquiry(createRequest({
    params: { id: enquiryId },
    body: { status: "lost" },
  }), res, throwNext);
  assert.equal(res.statusCode, 404);
});
