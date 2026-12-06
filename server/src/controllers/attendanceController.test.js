const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const { protect } = require("../middleware/authMiddleware");
const { requirePermission } = require("../middleware/permissionMiddleware");
const PERMISSIONS = require("../config/permissions");
const attendanceRoutes = require("../routes/attendanceRoutes");
const {
  checkIn,
  checkOut,
  correctAttendance,
  getAttendanceDashboard,
  getAttendanceHistory,
  getAttendanceReports,
  getMemberAttendance,
} = require("./attendanceController");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");

const gymId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const memberId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const attendanceId = "cccccccccccccccccccccccc";
const userId = "dddddddddddddddddddddddd";

const createRequest = (overrides = {}) => ({
  gym: { id: gymId, timezone: "Asia/Kolkata" },
  user: { id: userId, role: "GYM_OWNER", permissions: [] },
  body: {},
  params: {},
  query: {},
  ...overrides,
});

const throwNext = (error) => {
  if (error) throw error;
};

test("check-in stores server time and uses the resolved gym, not body-supplied tenant data", async (t) => {
  let createArgs;
  stubMethod(t, prisma.member, "findFirst", async (args) => {
    assert.equal(args.where.gymId, gymId);
    return { id: memberId };
  });
  stubMethod(t, prisma.attendance, "create", async (args) => {
    createArgs = args;
    return { id: args.data.id, ...args.data };
  });

  const res = createResponse();
  await checkIn(createRequest({
    body: { memberId, notes: "  Front desk  " },
  }), res, throwNext);

  assert.equal(res.statusCode, 201);
  assert.equal(createArgs.data.gymId, gymId);
  assert.equal(createArgs.data.memberId, memberId);
  assert.equal(createArgs.data.markedBy, userId);
  assert.equal(createArgs.data.status, "present");
  assert.equal(createArgs.data.notes, "Front desk");
  assert.ok(Math.abs(Date.now() - createArgs.data.checkInAt.getTime()) < 1000);
  assert.equal(createArgs.data.attendanceDate.toISOString().slice(0, 10),
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()));
});

test("dashboard derives absence and rate from currently eligible active members", async (t) => {
  let memberCount = 0;
  stubMethod(t, prisma.member, "count", async (args) => {
    assert.equal(args.where.gymId, gymId);
    memberCount += 1;
    return memberCount === 1 ? 5 : 4;
  });
  stubMethod(t, prisma.attendance, "count", async (args) => {
    assert.equal(args.where.gymId, gymId);
    return 2;
  });
  stubMethod(t, prisma.attendance, "groupBy", async () => []);
  stubMethod(t, prisma.attendance, "findMany", async () => []);

  const res = createResponse();
  await getAttendanceDashboard(createRequest(), res, throwNext);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.summary.totalActiveMembers, 5);
  assert.equal(res.body.summary.eligibleMembersToday, 4);
  assert.equal(res.body.summary.presentToday, 2);
  assert.equal(res.body.summary.absentToday, 2);
  assert.equal(res.body.summary.attendancePercentage, 50);
  assert.equal(res.body.trend.length, 7);
});

test("check-in rejects duplicate and concurrent unique-constraint conflicts", async (t) => {
  stubMethod(t, prisma.member, "findFirst", async () => ({ id: memberId }));
  stubMethod(t, prisma.attendance, "create", async () => {
    const error = new Error("unique conflict");
    error.code = "P2002";
    throw error;
  });

  const res = createResponse();
  await checkIn(createRequest({ body: { memberId } }), res, throwNext);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, "DUPLICATE_ATTENDANCE");
});

test("simultaneous check-ins result in one record and one duplicate response", async (t) => {
  let created = false;
  stubMethod(t, prisma.member, "findFirst", async () => ({ id: memberId }));
  stubMethod(t, prisma.attendance, "create", async (args) => {
    if (created) {
      const error = new Error("unique conflict");
      error.code = "P2002";
      throw error;
    }
    created = true;
    return { id: args.data.id, ...args.data };
  });

  const responses = [createResponse(), createResponse()];
  await Promise.all(responses.map((res) =>
    checkIn(createRequest({ body: { memberId } }), res, throwNext)
  ));
  assert.deepEqual(responses.map((res) => res.statusCode).sort(), [201, 409]);
});

test("check-in rejects inactive or cross-tenant members", async (t) => {
  let memberQuery;
  stubMethod(t, prisma.member, "findFirst", async (args) => {
    memberQuery = args;
    return null;
  });
  const res = createResponse();
  await checkIn(createRequest({ body: { memberId } }), res, throwNext);

  assert.equal(res.statusCode, 404);
  assert.equal(memberQuery.where.gymId, gymId);
  assert.equal(memberQuery.where.status, "active");
});

test("check-in rejects malformed IDs and caller-supplied gym IDs", async (t) => {
  stubMethod(t, prisma.member, "findFirst", async () => {
    assert.fail("Invalid check-in must not query member data");
  });

  const invalidIdResponse = createResponse();
  await checkIn(createRequest({ body: { memberId: "not-an-id" } }), invalidIdResponse, throwNext);
  assert.equal(invalidIdResponse.statusCode, 400);

  const suppliedGymResponse = createResponse();
  await checkIn(createRequest({
    body: { memberId, gymId: "eeeeeeeeeeeeeeeeeeeeeeee" },
  }), suppliedGymResponse, throwNext);
  assert.equal(suppliedGymResponse.statusCode, 400);
});

test("check-out updates only an unchecked record in the resolved gym", async (t) => {
  let updateArgs;
  stubMethod(t, prisma.attendance, "updateMany", async (args) => {
    updateArgs = args;
    return { count: 1 };
  });
  stubMethod(t, prisma.attendance, "findFirst", async () => ({
    id: attendanceId,
    checkInAt: new Date(Date.now() - 60000),
    checkOutAt: new Date(),
  }));
  const res = createResponse();
  await checkOut(createRequest({ params: { id: attendanceId } }), res, throwNext);

  assert.equal(res.statusCode, 200);
  assert.equal(updateArgs.where.gymId, gymId);
  assert.equal(updateArgs.where.checkOutAt, null);
  assert.ok(updateArgs.where.checkInAt.lt instanceof Date);
});

test("check-out rejects duplicate checkout, checkout before check-in, and other-tenant IDs", async (t) => {
  stubMethod(t, prisma.attendance, "updateMany", async () => ({ count: 0 }));
  const cases = [
    { existing: { id: attendanceId, checkInAt: new Date(0), checkOutAt: new Date(1) }, status: 409 },
    { existing: { id: attendanceId, checkInAt: new Date(Date.now() + 60000), checkOutAt: null }, status: 400 },
    { existing: null, status: 404 },
  ];
  for (const { existing, status } of cases) {
    stubMethod(t, prisma.attendance, "findFirst", async (args) => {
      assert.equal(args.where.gymId, gymId);
      return existing;
    });
    const res = createResponse();
    await checkOut(createRequest({ params: { id: attendanceId } }), res, throwNext);
    assert.equal(res.statusCode, status);
  }
});

test("history pagination is bounded to the authenticated tenant", async (t) => {
  let countArgs;
  let listArgs;
  stubMethod(t, prisma.attendance, "count", async (args) => {
    countArgs = args;
    return 23;
  });
  stubMethod(t, prisma.attendance, "findMany", async (args) => {
    listArgs = args;
    return [];
  });

  const res = createResponse();
  await getAttendanceHistory(createRequest({
    query: { page: "3", limit: "5", fromDate: "2026-12-01", toDate: "2026-12-02" },
  }), res, throwNext);

  assert.equal(res.statusCode, 200);
  assert.equal(countArgs.where.gymId, gymId);
  assert.equal(listArgs.skip, 10);
  assert.equal(listArgs.take, 5);
  assert.equal(res.body.pages, 5);
});

test("history rejects impossible and reversed date ranges", async (t) => {
  stubMethod(t, prisma.attendance, "count", async () => {
    assert.fail("Invalid date range must not run a query");
  });
  const invalidDate = createResponse();
  await getAttendanceHistory(createRequest({
    query: { fromDate: "2026-02-30", toDate: "2026-03-01" },
  }), invalidDate, throwNext);
  assert.equal(invalidDate.statusCode, 400);

  const reversedRange = createResponse();
  await getAttendanceHistory(createRequest({
    query: { fromDate: "2026-12-02", toDate: "2026-12-01" },
  }), reversedRange, throwNext);
  assert.equal(reversedRange.statusCode, 400);
});

test("attendance report calculates trend and eligible member-day percentage", async (t) => {
  stubMethod(t, prisma.attendance, "groupBy", async (args) => {
    if (args.by[0] === "attendanceDate") {
      return [
        { attendanceDate: new Date("2026-12-01T00:00:00.000Z"), _count: { _all: 1 } },
        { attendanceDate: new Date("2026-12-02T00:00:00.000Z"), _count: { _all: 1 } },
      ];
    }
    return [{ memberId, _count: { _all: 2 } }];
  });
  stubMethod(t, prisma.member, "findMany", async (args) => {
    assert.equal(args.where.gymId, gymId);
    return [{
      id: memberId,
      memberCode: "BMW-0001",
      joiningDate: new Date("2026-11-30T00:00:00.000Z"),
      user: { name: "Test Member" },
    }];
  });

  const res = createResponse();
  await getAttendanceReports(createRequest({
    query: { fromDate: "2026-12-01", toDate: "2026-12-02" },
  }), res, throwNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.summary.totalAttendance, 2);
  assert.equal(res.body.summary.eligibleMemberDays, 2);
  assert.equal(res.body.summary.attendancePercentage, 100);
  assert.equal(res.body.trend.length, 2);
  assert.equal(res.body.memberWise[0].attendancePercentage, 100);
});

test("member attendance lookup is tenant-scoped", async (t) => {
  let query;
  stubMethod(t, prisma.member, "findFirst", async (args) => {
    query = args;
    return null;
  });
  const res = createResponse();
  await getMemberAttendance(createRequest({
    params: { memberId },
    query: {},
  }), res, throwNext);

  assert.equal(res.statusCode, 404);
  assert.equal(query.where.gymId, gymId);
});

test("correction rejects check-out earlier than check-in and maps uniqueness conflicts", async (t) => {
  stubMethod(t, prisma.attendance, "findFirst", async () => ({
    id: attendanceId,
    checkInAt: new Date("2026-12-01T10:00:00.000Z"),
    checkOutAt: null,
  }));
  stubMethod(t, prisma.attendance, "update", async () => {
    const error = new Error("unique conflict");
    error.code = "P2002";
    throw error;
  });

  const invalid = createResponse();
  await correctAttendance(createRequest({
    params: { id: attendanceId },
    body: { checkOutAt: "2026-12-01T09:00:00.000Z" },
  }), invalid, throwNext);
  assert.equal(invalid.statusCode, 400);

  const duplicate = createResponse();
  await correctAttendance(createRequest({
    params: { id: attendanceId },
    body: { attendanceDate: "2026-12-01" },
  }), duplicate, throwNext);
  assert.equal(duplicate.statusCode, 409);
});

test("attendance routes require authentication and attendance permissions", async () => {
  const response = createResponse();
  await protect({ cookies: {} }, response, throwNext);
  assert.equal(response.statusCode, 401);

  const missingPermission = createResponse();
  requirePermission(PERMISSIONS.ATTENDANCE_MARK)(
    { user: { role: "GYM_STAFF", permissions: [] } },
    missingPermission,
    throwNext
  );
  assert.equal(missingPermission.statusCode, 403);

  const correctionRoute = attendanceRoutes.stack.find(
    (layer) => layer.route?.path === "/:id" && layer.route.methods.patch
  );
  assert.ok(correctionRoute, "correction route should be registered");
  let correctionHandlerCalled = false;
  const correctionResponse = createResponse();
  correctionRoute.route.stack[0].handle(
    { user: { role: "GYM_STAFF", permissions: [] } },
    correctionResponse,
    () => { correctionHandlerCalled = true; }
  );
  assert.equal(correctionResponse.statusCode, 403);
  assert.equal(correctionHandlerCalled, false);
});
