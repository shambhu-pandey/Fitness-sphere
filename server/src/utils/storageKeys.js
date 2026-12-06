const crypto = require("node:crypto");
const GYM_MEDIA_KINDS = ["logo", "favicon", "cover", "gallery", "facility", "trainer"];

const FILE_CATEGORIES = ["logos", "members", "trainers", "gallery", "documents"];

const tenantPrefix = (gymId, category) => `gyms/${gymId}/${category}/`;

const createStorageKey = ({ gymId, category, resourceId, extension }) => {
  if (!FILE_CATEGORIES.includes(category)) {
    throw Object.assign(new Error("Unsupported file category."), {
      status: 400,
      code: "INVALID_FILE_CATEGORY",
    });
  }
  const resourcePath = resourceId ? `${resourceId}/` : "";
  return `${tenantPrefix(gymId, category)}${resourcePath}${crypto.randomUUID()}.${extension}`;
};

const isTenantStorageKey = ({ key, gymId, category }) => {
  if (typeof key !== "string" || key.length > 1024 || key.includes("\\") || key.includes("\0")) {
    return false;
  }
  const parts = key.split("/");
  if (parts.some((part) => part === "." || part === ".." || part.length === 0)) return false;
  return FILE_CATEGORIES.includes(category) && key.startsWith(tenantPrefix(gymId, category));
};

const mediaPrefix = (gymId, kind) => {
  if (kind === "logo" || kind === "favicon" || kind === "cover") return `gyms/${gymId}/branding/${kind}/`;
  if (kind === "gallery") return `gyms/${gymId}/gallery/`;
  if (kind === "facility") return `gyms/${gymId}/facilities/`;
  if (kind === "trainer") return `gyms/${gymId}/trainers/`;
  return null;
};

const createGymMediaKey = ({ gymId, kind, extension }) => {
  const prefix = mediaPrefix(gymId, kind);
  if (!prefix) throw Object.assign(new Error("Unsupported gym media type."), { status: 400, code: "INVALID_MEDIA_KIND" });
  return `${prefix}${crypto.randomUUID()}.${extension}`;
};

const createApplicationMediaKey = ({ applicationId, kind, extension }) => {
  if (!/^[a-f0-9]{24}$/i.test(applicationId) || !["logo", "cover", "gallery"].includes(kind)) {
    throw Object.assign(new Error("Invalid application media target."), { status: 400, code: "INVALID_MEDIA_TARGET" });
  }
  return `applications/${applicationId}/${kind}/${crypto.randomUUID()}.${extension}`;
};

const isGymMediaKey = ({ key, gymId, kind }) => {
  const prefix = mediaPrefix(gymId, kind);
  return Boolean(prefix && typeof key === "string" && key.length <= 1024 && !key.includes("\\") && !key.includes("\0") && !key.split("/").some((part) => part === ".." || part === ".") && key.startsWith(prefix));
};

module.exports = { FILE_CATEGORIES, GYM_MEDIA_KINDS, createStorageKey, createGymMediaKey, createApplicationMediaKey, isGymMediaKey, isTenantStorageKey, mediaPrefix, tenantPrefix };
