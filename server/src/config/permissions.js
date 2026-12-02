
const PERMISSIONS = {
  MEMBERS_VIEW: "members:view",
  MEMBERS_CREATE: "members:create",
  MEMBERS_UPDATE: "members:update",
  MEMBERS_DELETE: "members:delete",

  STAFF_VIEW: "staff:view",
  STAFF_CREATE: "staff:create",
  STAFF_UPDATE: "staff:update",
  STAFF_DELETE: "staff:delete",

  PLANS_VIEW: "plans:view",
  PLANS_MANAGE: "plans:manage",

  ATTENDANCE_VIEW: "attendance:view",
  ATTENDANCE_MARK: "attendance:mark",

  PAYMENTS_VIEW: "payments:view",
  PAYMENTS_CREATE: "payments:create",
  PAYMENTS_REFUND: "payments:refund",

  REPORTS_VIEW: "reports:view",
  SETTINGS_MANAGE: "settings:manage",
  BILLING_MANAGE: "billing:manage",
};

module.exports = PERMISSIONS;
