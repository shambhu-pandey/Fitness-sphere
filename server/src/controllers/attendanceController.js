const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");
const {
  addCalendarDays,
  countCalendarDays,
  dateFromString,
  eligibleStart,
  getLocalDate,
  getTimeZone,
  localDayEndAsUtc,
} = require("../utils/gymDate");
const {
  attendanceIdParamsSchema,
  checkInSchema,
  correctionSchema,
  historyQuerySchema,
  memberIdParamsSchema,
  memberSearchQuerySchema,
  reportQuerySchema,
  todayQuerySchema,
} = require("../validators/attendanceValidator");

const ATTENDED_STATUSES = ["present", "late"];
const MAX_REPORT_DAYS = 366;

const serializeAttendance = (attendance) => ({
  ...attendance,
  _id: attendance.id,
});

const invalidRequest = (res, error, message) =>
  res.status(400).json({
    success: false,
    message,
    errors: error.flatten(),
  });

const getAttendanceDashboard = async (req, res, next) => {
  try {
    const gymId = req.gym.id;
    const timeZone = getTimeZone(req.gym);
    const now = new Date();
    const today = getLocalDate(now, timeZone);
    const todayDate = dateFromString(today);
    const trendStart = addCalendarDays(today, -6);
    const [activeMembers, eligibleMembersToday, presentToday, trendRows, recentCheckins] = await Promise.all([
      prisma.member.count({
        where: { gymId, status: "active" },
      }),
      prisma.member.count({
        where: { gymId, status: "active", joiningDate: { lte: now } },
      }),
      prisma.attendance.count({
        where: {
          gymId,
          attendanceDate: todayDate,
          status: { in: ATTENDED_STATUSES },
          member: { is: { status: "active" } },
        },
      }),
      prisma.attendance.groupBy({
        by: ["attendanceDate"],
        where: {
          gymId,
          attendanceDate: { gte: dateFromString(trendStart), lte: todayDate },
          status: { in: ATTENDED_STATUSES },
          member: { is: { status: "active" } },
        },
        _count: { _all: true },
      }),
      prisma.attendance.findMany({
        where: {
          gymId,
          attendanceDate: todayDate,
          status: { in: ATTENDED_STATUSES },
          member: { is: { status: "active" } },
        },
        orderBy: { checkInAt: "desc" },
        take: 8,
        select: {
          id: true,
          memberId: true,
          checkInAt: true,
          checkOutAt: true,
          status: true,
          member: {
            select: {
              memberCode: true,
              user: { select: { name: true } },
            },
          },
        },
      }),
    ]);

    const countsByDate = new Map(
      trendRows.map((row) => [row.attendanceDate.toISOString().slice(0, 10), row._count._all])
    );
    const trend = Array.from({ length: 7 }, (_, index) => {
      const date = addCalendarDays(trendStart, index);
      return { date, present: countsByDate.get(date) || 0 };
    });
    const absentToday = Math.max(0, eligibleMembersToday - presentToday);

    return res.status(200).json({
      success: true,
      summary: {
        totalActiveMembers: activeMembers,
        eligibleMembersToday,
        presentToday,
        absentToday,
        attendancePercentage: eligibleMembersToday
          ? Number(((presentToday / eligibleMembersToday) * 100).toFixed(2))
          : 0,
      },
      recentCheckins: recentCheckins.map(serializeAttendance),
      trend,
      timezone: timeZone,
    });
  } catch (error) {
    return next(error);
  }
};

const buildAttendanceWhere = (gymId, filters) => {
  const where = { gymId };
  if (filters.fromDate || filters.toDate) {
    where.attendanceDate = {};
    if (filters.fromDate) where.attendanceDate.gte = dateFromString(filters.fromDate);
    if (filters.toDate) where.attendanceDate.lte = dateFromString(filters.toDate);
  }
  if (filters.memberId) where.memberId = filters.memberId;
  if (filters.status) where.status = filters.status;
  if (filters.search) {
    where.member = {
      is: {
        OR: [
          { memberCode: { contains: filters.search, mode: "insensitive" } },
          { user: { is: { name: { contains: filters.search, mode: "insensitive" } } } },
        ],
      },
    };
  }
  return where;
};

const ATTENDANCE_SELECT = {
  id: true,
  gymId: true,
  memberId: true,
  attendanceDate: true,
  checkInAt: true,
  checkOutAt: true,
  status: true,
  method: true,
  notes: true,
  markedBy: true,
  createdAt: true,
  updatedAt: true,
  member: {
    select: {
      memberCode: true,
      user: { select: { name: true } },
    },
  },
};

const getTodayAttendance = async (req, res, next) => {
  try {
    const parsed = todayQuerySchema.safeParse(req.query);
    if (!parsed.success) return invalidRequest(res, parsed.error, "Invalid attendance filters.");
    const { page, limit, search, status, sort } = parsed.data;
    const today = getLocalDate(new Date(), getTimeZone(req.gym));
    const where = buildAttendanceWhere(req.gym.id, {
      fromDate: today,
      toDate: today,
      search,
      status,
    });
    const [total, attendance] = await Promise.all([
      prisma.attendance.count({ where }),
      prisma.attendance.findMany({
        where,
        select: ATTENDANCE_SELECT,
        orderBy: { checkInAt: sort },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return res.status(200).json({
      success: true,
      attendance: attendance.map(serializeAttendance),
      total,
      page,
      limit,
      pages: Math.ceil(total / limit),
    });
  } catch (error) {
    return next(error);
  }
};

const searchAttendanceMembers = async (req, res, next) => {
  try {
    const parsed = memberSearchQuerySchema.safeParse(req.query);
    if (!parsed.success) return invalidRequest(res, parsed.error, "Invalid member search filters.");
    const { page, limit, search } = parsed.data;
    const userWhere = { role: "GYM_MEMBER" };
    if (search) userWhere.name = { contains: search, mode: "insensitive" };
    const where = { gymId: req.gym.id, status: "active" };
    if (search) {
      where.OR = [
        { memberCode: { contains: search, mode: "insensitive" } },
        { user: { is: userWhere } },
      ];
    } else {
      where.user = { is: userWhere };
    }

    const [total, members] = await Promise.all([
      prisma.member.count({ where }),
      prisma.member.findMany({
        where,
        select: { id: true, memberCode: true, user: { select: { name: true } } },
        orderBy: { user: { name: "asc" } },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return res.status(200).json({
      success: true,
      members: members.map((member) => ({ ...member, _id: member.id })),
      total,
      page,
      limit,
      pages: Math.ceil(total / limit),
    });
  } catch (error) {
    return next(error);
  }
};

const checkIn = async (req, res, next) => {
  try {
    const parsed = checkInSchema.safeParse(req.body);
    if (!parsed.success) return invalidRequest(res, parsed.error, "Invalid check-in details.");
    const gymId = req.gym.id;
    const now = new Date();
    const member = await prisma.member.findFirst({
      where: {
        id: parsed.data.memberId,
        gymId,
        status: "active",
        joiningDate: { lte: now },
      },
      select: { id: true },
    });
    if (!member) {
      return res.status(404).json({
        success: false,
        message: "Active member not found in this gym.",
      });
    }

    const attendanceDate = dateFromString(getLocalDate(now, getTimeZone(req.gym)));
    try {
      const attendance = await prisma.attendance.create({
        data: {
          id: generateObjectId(),
          gymId,
          memberId: member.id,
          attendanceDate,
          checkInAt: now,
          status: "present",
          method: "manual",
          notes: parsed.data.notes || "",
          markedBy: req.user.id,
        },
        select: ATTENDANCE_SELECT,
      });
      return res.status(201).json({
        success: true,
        message: "Attendance checked in successfully.",
        attendance: serializeAttendance(attendance),
      });
    } catch (error) {
      if (error.code === "P2002") {
        return res.status(409).json({
          success: false,
          message: "Attendance has already been checked in for this member today.",
          code: "DUPLICATE_ATTENDANCE",
        });
      }
      throw error;
    }
  } catch (error) {
    return next(error);
  }
};

const checkOut = async (req, res, next) => {
  try {
    const parsed = attendanceIdParamsSchema.safeParse(req.params);
    if (!parsed.success) return invalidRequest(res, parsed.error, "Invalid attendance ID.");
    const now = new Date();
    const result = await prisma.attendance.updateMany({
      where: {
        id: parsed.data.id,
        gymId: req.gym.id,
        checkOutAt: null,
        checkInAt: { lt: now },
      },
      data: { checkOutAt: now },
    });
    if (result.count === 0) {
      const existing = await prisma.attendance.findFirst({
        where: { id: parsed.data.id, gymId: req.gym.id },
        select: { id: true, checkInAt: true, checkOutAt: true },
      });
      if (!existing) {
        return res.status(404).json({ success: false, message: "Attendance record not found." });
      }
      if (existing.checkOutAt) {
        return res.status(409).json({ success: false, message: "Attendance has already been checked out." });
      }
      return res.status(400).json({
        success: false,
        message: "Check-out must be later than check-in.",
      });
    }
    const attendance = await prisma.attendance.findFirst({
      where: { id: parsed.data.id, gymId: req.gym.id },
      select: ATTENDANCE_SELECT,
    });
    return res.status(200).json({
      success: true,
      message: "Attendance checked out successfully.",
      attendance: serializeAttendance(attendance),
    });
  } catch (error) {
    return next(error);
  }
};

const getAttendanceHistory = async (req, res, next) => {
  try {
    const parsed = historyQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return invalidRequest(res, parsed.error, "Invalid attendance history filters.");
    }
    const { page, limit, fromDate, toDate, memberId, search, status } = parsed.data;
    if (fromDate && toDate && fromDate > toDate) {
      return res.status(400).json({ success: false, message: "From date must be on or before to date." });
    }
    const where = buildAttendanceWhere(req.gym.id, {
      fromDate, toDate, memberId, search, status,
    });
    const [total, attendance] = await Promise.all([
      prisma.attendance.count({ where }),
      prisma.attendance.findMany({
        where,
        select: ATTENDANCE_SELECT,
        orderBy: [{ attendanceDate: "desc" }, { checkInAt: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return res.status(200).json({
      success: true,
      attendance: attendance.map(serializeAttendance),
      total,
      page,
      limit,
      pages: Math.ceil(total / limit),
    });
  } catch (error) {
    return next(error);
  }
};

const getMemberAttendance = async (req, res, next) => {
  try {
    const params = memberIdParamsSchema.safeParse(req.params);
    const query = todayQuerySchema.pick({ page: true, limit: true }).safeParse(req.query);
    if (!params.success) return invalidRequest(res, params.error, "Invalid member ID.");
    if (!query.success) return invalidRequest(res, query.error, "Invalid pagination values.");

    const gymId = req.gym.id;
    const timeZone = getTimeZone(req.gym);
    const now = new Date();
    const today = getLocalDate(now, timeZone);
    const member = await prisma.member.findFirst({
      where: { id: params.data.memberId, gymId },
      select: {
        id: true,
        memberCode: true,
        status: true,
        joiningDate: true,
        user: { select: { name: true } },
      },
    });
    if (!member) {
      return res.status(404).json({ success: false, message: "Member not found in this gym." });
    }

    const { page, limit } = query.data;
    const monthStart = `${today.slice(0, 7)}-01`;
    const [total, presentDays, latestAttendance, attendance, monthRows] = await Promise.all([
      prisma.attendance.count({ where: { gymId, memberId: member.id } }),
      prisma.attendance.count({
        where: { gymId, memberId: member.id, status: { in: ATTENDED_STATUSES } },
      }),
      prisma.attendance.findFirst({
        where: { gymId, memberId: member.id },
        orderBy: { attendanceDate: "desc" },
        select: { attendanceDate: true },
      }),
      prisma.attendance.findMany({
        where: { gymId, memberId: member.id },
        select: ATTENDANCE_SELECT,
        orderBy: [{ attendanceDate: "desc" }, { checkInAt: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.attendance.findMany({
        where: {
          gymId,
          memberId: member.id,
          attendanceDate: { gte: dateFromString(monthStart), lte: dateFromString(today) },
        },
        select: { attendanceDate: true, status: true },
      }),
    ]);
    const lastDate = latestAttendance
      ? latestAttendance.attendanceDate.toISOString().slice(0, 10)
      : null;
    const activeSinceNow = member.joiningDate <= now;
    const eligibleEnd = member.status === "active"
      ? (activeSinceNow ? today : addCalendarDays(today, -1))
      : (lastDate ? (lastDate < today ? lastDate : today) : null);
    const joinedOn = getLocalDate(member.joiningDate, timeZone);
    const eligibleDays = countCalendarDays(joinedOn, eligibleEnd);
    const monthEnd = member.status === "active"
      ? (activeSinceNow ? today : addCalendarDays(today, -1))
      : (lastDate ? (lastDate < today ? lastDate : today) : null);
    const eligibleMonthDays = countCalendarDays(
      joinedOn > monthStart ? joinedOn : monthStart,
      monthEnd
    );
    const monthPresentDays = monthRows.filter((row) =>
      ATTENDED_STATUSES.includes(row.status)
    ).length;

    return res.status(200).json({
      success: true,
      member: {
        id: member.id,
        _id: member.id,
        name: member.user.name,
        memberCode: member.memberCode,
        status: member.status,
      },
      attendance: attendance.map(serializeAttendance),
      total,
      page,
      limit,
      pages: Math.ceil(total / limit),
      summary: {
        totalAttendanceDays: total,
        presentDays,
        eligibleDays,
        attendancePercentage: eligibleDays
          ? Number(((presentDays / eligibleDays) * 100).toFixed(2))
          : 0,
        currentMonth: {
          eligibleDays: eligibleMonthDays,
          presentDays: monthPresentDays,
          attendancePercentage: eligibleMonthDays
            ? Number(((monthPresentDays / eligibleMonthDays) * 100).toFixed(2))
            : 0,
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

const correctAttendance = async (req, res, next) => {
  try {
    const params = attendanceIdParamsSchema.safeParse(req.params);
    const parsed = correctionSchema.safeParse(req.body);
    if (!params.success) return invalidRequest(res, params.error, "Invalid attendance ID.");
    if (!parsed.success) return invalidRequest(res, parsed.error, "Invalid attendance correction.");

    const where = { id: params.data.id, gymId: req.gym.id };
    const existing = await prisma.attendance.findFirst({
      where,
      select: {
        id: true,
        checkInAt: true,
        checkOutAt: true,
        member: { select: { joiningDate: true } },
      },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Attendance record not found." });
    }
    const checkInAt = parsed.data.checkInAt
      ? new Date(parsed.data.checkInAt)
      : existing.checkInAt;
    const checkOutAt = Object.prototype.hasOwnProperty.call(parsed.data, "checkOutAt")
      ? (parsed.data.checkOutAt ? new Date(parsed.data.checkOutAt) : null)
      : existing.checkOutAt;
    const now = new Date();
    if (parsed.data.checkInAt && checkInAt > now) {
      return res.status(400).json({
        success: false,
        message: "Check-in cannot be corrected to a future time.",
      });
    }
    if (parsed.data.checkOutAt && checkOutAt > now) {
      return res.status(400).json({
        success: false,
        message: "Check-out cannot be corrected to a future time.",
      });
    }
    if (checkOutAt && checkOutAt <= checkInAt) {
      return res.status(400).json({
        success: false,
        message: "Check-out must be later than check-in.",
      });
    }
    const hasDateCorrection =
      Object.prototype.hasOwnProperty.call(parsed.data, "attendanceDate") ||
      Object.prototype.hasOwnProperty.call(parsed.data, "checkInAt");
    const effectiveDate = parsed.data.attendanceDate ||
      getLocalDate(checkInAt, getTimeZone(req.gym));
    if (hasDateCorrection) {
      if (getLocalDate(checkInAt, getTimeZone(req.gym)) !== effectiveDate) {
        return res.status(400).json({
          success: false,
          message: "Attendance date must match the gym-local date of check-in.",
        });
      }
      if (existing.member &&
          effectiveDate < getLocalDate(existing.member.joiningDate, getTimeZone(req.gym))) {
        return res.status(400).json({
          success: false,
          message: "Attendance date cannot be before the member's joining date.",
        });
      }
    }
    try {
      const attendance = await prisma.attendance.update({
        where: { gymId_id: { gymId: req.gym.id, id: params.data.id } },
        data: {
          ...parsed.data,
          attendanceDate: hasDateCorrection ? dateFromString(effectiveDate) : undefined,
          checkInAt: parsed.data.checkInAt
            ? new Date(parsed.data.checkInAt)
            : undefined,
          checkOutAt: Object.prototype.hasOwnProperty.call(parsed.data, "checkOutAt")
            ? checkOutAt
            : undefined,
        },
        select: ATTENDANCE_SELECT,
      });
      return res.status(200).json({
        success: true,
        message: "Attendance corrected successfully.",
        attendance: serializeAttendance(attendance),
      });
    } catch (error) {
      if (error.code === "P2002") {
        return res.status(409).json({
          success: false,
          message: "Another attendance record already exists for that member and date.",
          code: "DUPLICATE_ATTENDANCE",
        });
      }
      throw error;
    }
  } catch (error) {
    return next(error);
  }
};

const getAttendanceReports = async (req, res, next) => {
  try {
    const parsed = reportQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return invalidRequest(res, parsed.error, "Invalid attendance report filters.");
    }
    const gymId = req.gym.id;
    const timeZone = getTimeZone(req.gym);
    const now = new Date();
    const today = getLocalDate(now, timeZone);
    const { period, memberId } = parsed.data;
    const toDate = parsed.data.toDate || today;
    let fromDate = parsed.data.fromDate;
    if (!fromDate) {
      if (period === "daily") fromDate = toDate;
      else if (period === "weekly") fromDate = addCalendarDays(toDate, -6);
      else fromDate = `${toDate.slice(0, 7)}-01`;
    }
    if (fromDate > toDate || toDate > today) {
      return res.status(400).json({
        success: false,
        message: "Report dates must be ordered and cannot include future dates.",
      });
    }
    if (countCalendarDays(fromDate, toDate) > MAX_REPORT_DAYS) {
      return res.status(400).json({
        success: false,
        message: `Report date range cannot exceed ${MAX_REPORT_DAYS} days.`,
      });
    }

    const where = {
      gymId,
      attendanceDate: { gte: dateFromString(fromDate), lte: dateFromString(toDate) },
      status: { in: ATTENDED_STATUSES },
      ...(memberId ? { memberId } : {}),
    };
    const lastDateCutoff = toDate === today
      ? now
      : localDayEndAsUtc(toDate, timeZone);
    const [dailyRows, memberRows, activeMembers] = await Promise.all([
      prisma.attendance.groupBy({
        by: ["attendanceDate"],
        where: { ...where, member: { is: { status: "active" } } },
        _count: { _all: true },
      }),
      prisma.attendance.groupBy({
        by: ["memberId"],
        where: { ...where, member: { is: { status: "active" } } },
        _count: { _all: true },
      }),
      prisma.member.findMany({
        where: {
          gymId,
          status: "active",
          joiningDate: { lte: lastDateCutoff },
          ...(memberId ? { id: memberId } : {}),
        },
        select: {
          id: true,
          memberCode: true,
          joiningDate: true,
          user: { select: { name: true } },
        },
      }),
    ]);
    const countsByDate = new Map(
      dailyRows.map((row) => [
        row.attendanceDate.toISOString().slice(0, 10),
        row._count._all,
      ])
    );
    const trend = [];
    let eligibleMemberDays = 0;
    let totalAttendance = 0;
    for (let date = fromDate; date <= toDate; date = addCalendarDays(date, 1)) {
      const count = countsByDate.get(date) || 0;
      const eligibilityCutoff = date === today
        ? now
        : localDayEndAsUtc(date, timeZone);
      const eligibleMembers = activeMembers.filter(
        (member) => member.joiningDate <= eligibilityCutoff
      ).length;
      eligibleMemberDays += eligibleMembers;
      totalAttendance += count;
      trend.push({
        date,
        attendance: count,
        eligibleMembers,
        attendancePercentage: eligibleMembers
          ? Number(((count / eligibleMembers) * 100).toFixed(2))
          : 0,
      });
    }

    const activeById = new Map(activeMembers.map((member) => [member.id, member]));
    const memberWise = memberRows.flatMap((row) => {
      const member = activeById.get(row.memberId);
      if (!member) return [];
      const eligibleDays = countCalendarDays(
        eligibleStart(member, timeZone, fromDate),
        toDate
      );
      const presentDays = row._count._all;
      return [{
        memberId: member.id,
        memberCode: member.memberCode,
        name: member.user.name,
        presentDays,
        eligibleDays,
        attendancePercentage: eligibleDays
          ? Number(((presentDays / eligibleDays) * 100).toFixed(2))
          : 0,
      }];
    }).sort((left, right) => left.name.localeCompare(right.name));

    return res.status(200).json({
      success: true,
      period,
      fromDate,
      toDate,
      summary: {
        totalAttendance,
        eligibleMemberDays,
        attendancePercentage: eligibleMemberDays
          ? Number(((totalAttendance / eligibleMemberDays) * 100).toFixed(2))
          : 0,
      },
      trend,
      memberWise,
      timezone: timeZone,
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  checkIn,
  checkOut,
  correctAttendance,
  getAttendanceDashboard,
  getAttendanceHistory,
  getAttendanceReports,
  getMemberAttendance,
  getTodayAttendance,
  searchAttendanceMembers,
};