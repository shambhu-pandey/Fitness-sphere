const jwt = require("jsonwebtoken");
const { Prisma } = require("../../generated/prisma");
const { prisma } = require("../config/prisma");
const PERMISSIONS = require("../config/permissions");

const invalidTokenResponse = (res) => res.status(401).json({
  success: false,
  message: "Invalid or expired authentication token.",
});

const authenticateMemberList = async (req, res, next) => {
  try {
    const token = req.cookies?.accessToken;
    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError) return invalidTokenResponse(res);
      throw error;
    }

    if (typeof decoded.userId !== "string" || typeof decoded.gymId !== "string") {
      return invalidTokenResponse(res);
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
    const search = String(req.query.search || "").trim();
    const status = ["active", "inactive", "blocked"].includes(req.query.status)
      ? req.query.status
      : null;
    const searchFilter = search
      ? Prisma.sql`AND (
          POSITION(LOWER(${search}) IN LOWER(member_user."name")) > 0
          OR POSITION(LOWER(${search}) IN LOWER(member_user."email")) > 0
          OR POSITION(LOWER(${search}) IN LOWER(COALESCE(member_user."phone", ''))) > 0
        )`
      : Prisma.empty;
    const statusFilter = status
      ? Prisma.sql`AND m."status" = ${status}::"MemberStatus"`
      : Prisma.empty;

    const queryStart = process.hrtime.bigint();
    const [result] = await prisma.$queryRaw`
      WITH auth AS MATERIALIZED (
        SELECT "id", "gymId", "name", "email", "role", "permissions", "status"
        FROM "User"
        WHERE "id" = ${decoded.userId}
          AND "gymId" = ${decoded.gymId}
          AND "status" = 'active'::"UserStatus"
      ), filtered AS MATERIALIZED (
        SELECT
          m."id",
          m."gymId",
          m."userId",
          m."memberCode",
          m."dateOfBirth",
          m."gender",
          m."address",
          m."emergencyContact",
          m."joiningDate",
          m."notes",
          m."status",
          m."__v" AS "mongoVersion",
          m."createdAt",
          m."updatedAt",
          jsonb_build_object(
            'id', member_user."id",
            'name', member_user."name",
            'email', member_user."email",
            'phone', member_user."phone",
            'status', member_user."status"
          ) AS "user"
        FROM "Member" m
        JOIN "User" member_user
          ON member_user."gymId" = m."gymId"
          AND member_user."id" = m."userId"
        CROSS JOIN auth a
        WHERE m."gymId" = ${req.gym.id}
          AND m."gymId" = ${decoded.gymId}
          AND member_user."role" = 'GYM_MEMBER'::"UserRole"
          AND (
            a."role" = 'GYM_OWNER'::"UserRole"
            OR (
              a."role" = 'GYM_STAFF'::"UserRole"
              AND ${PERMISSIONS.MEMBERS_VIEW} = ANY(a."permissions")
            )
          )
          ${statusFilter}
          ${searchFilter}
      )
      SELECT
        (SELECT jsonb_build_object(
          'id', "id", 'gymId', "gymId", 'name', "name", 'email', "email",
          'role', "role", 'permissions', "permissions", 'status', "status"
        ) FROM auth) AS "authUser",
        (SELECT COUNT(*)::int FROM filtered) AS "total",
        COALESCE((
          SELECT jsonb_agg(to_jsonb(page_row) ORDER BY page_row."createdAt" DESC)
          FROM (
            SELECT * FROM filtered
            ORDER BY "createdAt" DESC
            OFFSET ${(page - 1) * limit}
            LIMIT ${limit}
          ) page_row
        ), '[]'::jsonb) AS "members"
    `;
    console.log(
      `[DB] Authenticated member page + count: ${(Number(process.hrtime.bigint() - queryStart) / 1e6).toFixed(2)} ms`
    );

    if (!result.authUser) {
      return res.status(401).json({
        success: false,
        message: "Invalid or inactive user.",
      });
    }

    req.user = result.authUser;
    req.memberListPage = {
      members: result.members,
      total: result.total,
      page,
      limit,
    };
    return next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) return invalidTokenResponse(res);
    return next(error);
  }
};

module.exports = { authenticateMemberList };
