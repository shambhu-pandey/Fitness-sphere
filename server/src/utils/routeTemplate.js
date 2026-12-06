const routeTemplate = (req) => {
  const originalPath = String(req.originalUrl || req.path || req.url || "UNKNOWN").split("?", 1)[0];
  const routePath = req.route?.path;
  if (typeof routePath !== "string") return originalPath;
  const routeSegments = routePath.split("/").filter(Boolean);
  const pathSegments = originalPath.split("/").filter(Boolean);
  if (routeSegments.length > pathSegments.length) return originalPath;
  return `/${[...pathSegments.slice(0, pathSegments.length - routeSegments.length), ...routeSegments].join("/")}`;
};

module.exports = routeTemplate;
