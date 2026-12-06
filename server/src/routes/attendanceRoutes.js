const express = require("express");
const {
  checkIn,
  checkOut,
  correctAttendance,
  getAttendanceDashboard,
  getAttendanceHistory,
  getAttendanceReports,
  getMemberAttendance,
  getTodayAttendance,
  searchAttendanceMembers,
} = require("../controllers/attendanceController");
const { resolveTenantAndProtect } = require("../middleware/authMiddleware");
const { requirePermission } = require("../middleware/permissionMiddleware");
const {
  requireActiveGym,
  verifyUserTenant,
} = require("../middleware/tenantMiddleware");
const PERMISSIONS = require("../config/permissions");

const router = express.Router();

router.use(resolveTenantAndProtect, requireActiveGym, verifyUserTenant);

router.get(
  "/dashboard",
  requirePermission(PERMISSIONS.ATTENDANCE_VIEW),
  getAttendanceDashboard
);
router.get(
  "/today",
  requirePermission(PERMISSIONS.ATTENDANCE_VIEW),
  getTodayAttendance
);
router.get(
  "/members",
  requirePermission(PERMISSIONS.ATTENDANCE_VIEW),
  searchAttendanceMembers
);
router.get(
  "/history",
  requirePermission(PERMISSIONS.ATTENDANCE_VIEW),
  getAttendanceHistory
);
router.get(
  "/member/:memberId",
  requirePermission(PERMISSIONS.ATTENDANCE_VIEW),
  getMemberAttendance
);
router.get(
  "/reports",
  requirePermission(PERMISSIONS.ATTENDANCE_VIEW),
  getAttendanceReports
);
router.post(
  "/check-in",
  requirePermission(PERMISSIONS.ATTENDANCE_MARK),
  checkIn
);
router.patch(
  "/:id/check-out",
  requirePermission(PERMISSIONS.ATTENDANCE_MARK),
  checkOut
);
router.patch(
  "/:id",
  requirePermission(PERMISSIONS.ATTENDANCE_MARK),
  correctAttendance
);

module.exports = router;
