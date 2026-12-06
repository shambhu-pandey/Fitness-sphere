const denyTenantWebsiteManagement = (_req, res) => res.status(403).json({
  success: false,
  code: "PLATFORM_ADMIN_REQUIRED",
  message: "Public website changes are managed by the Fitness Sphere Admin team.",
});

module.exports = { denyTenantWebsiteManagement };
