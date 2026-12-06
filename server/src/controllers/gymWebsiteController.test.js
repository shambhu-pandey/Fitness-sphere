const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const dns = require("node:dns/promises");
const https = require("node:https");
const { EventEmitter } = require("node:events");
const storage = require("../services/fileStorage");
const { createResponse, stubMethod } = require("../tests/runtimeTestUtils");
const {
  deleteGymMedia, getGymWebsiteSettings, publishGymWebsite, updateGymProfile,
  updateGymWebsiteSettings, updateWebsiteContent, uploadGymMedia,
} = require("./gymWebsiteController");
const { getPublicGymSite } = require("./publicGymController");
const { verifyWebsiteDeployment } = require("../services/websiteDeploymentVerification");
const { denyTenantWebsiteManagement } = require("../middleware/tenantWebsiteManagementMiddleware");

const gymA = "aaaaaaaaaaaaaaaaaaaaaaaa";
const gymB = "bbbbbbbbbbbbbbbbbbbbbbbb";
const baseGym = (overrides = {}) => ({
  id: gymA, gymName: "Gym A", slug: "gym-a", email: "owner@gym-a.test", phone: "1234567890",
  address: { city: "Pune", country: "India" }, logo: "", websiteSettings: { description: "Published intro" },
  websiteDraft: null, websitePublishedAt: null, domains: [], ...overrides,
});

test("gym profile accepts the frontend payload, saves a draft, and scopes writes to the authenticated gym", async (t) => {
  let updateArgs;
  stubMethod(t, prisma.gym, "findUnique", async (args) => { assert.deepEqual(args.where, { id: gymA }); return baseGym(); });
  stubMethod(t, prisma.gym, "updateMany", async (args) => { updateArgs = args; return { count: 1 }; });
  const res = createResponse();
  await updateGymProfile({ gym: { id: gymA }, body: { gymName: "Gym A New", email: "new@gym-a.test", gymId: gymB } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 400);
  assert.equal(updateArgs, undefined);

  const valid = createResponse();
  await updateGymProfile({ gym: { id: gymA }, body: { gymName: "Gym A New" } }, valid, (error) => { throw error; });
  assert.deepEqual(updateArgs.where, { id: gymA });
  assert.equal(updateArgs.data.websiteDraft.profile.gymName, "Gym A New");
  assert.equal(updateArgs.data.gymName, undefined);
  assert.equal(valid.body.draftStatus.hasUnpublishedChanges, true);
});

test("gym profile accepts legitimately empty optional fields", async (t) => {
  let savedDraft;
  stubMethod(t, prisma.gym, "findUnique", async () => baseGym());
  stubMethod(t, prisma.gym, "updateMany", async ({ where, data }) => { assert.equal(where.id, gymA); savedDraft = data.websiteDraft; return { count: 1 }; });
  const res = createResponse();
  await updateGymProfile({ gym: { id: gymA }, body: {
    gymName: "Gym A", email: "", phone: "", whatsappNumber: "", address: { city: "", country: "" },
    establishedYear: null, category: "", mapLink: "", openingHours: Object.fromEntries(
      ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => [day, { open: "", close: "", closed: false }]),
    ), closedDays: [], holidayClosure: "",
  } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 200);
  assert.equal(savedDraft.profile.email, "");
  assert.equal(savedDraft.profile.phone, "");
});

test("gym profile returns field-level errors for missing required and invalid values", async () => {
  const missing = createResponse();
  await updateGymProfile({ gym: { id: gymA }, body: { gymName: " " } }, missing, (error) => { throw error; });
  assert.equal(missing.statusCode, 400);
  assert.ok(missing.body.errors.gymName);

  const invalid = createResponse();
  await updateGymProfile({ gym: { id: gymA }, body: { email: "not-an-email", mapLink: "http://unsafe.example", openingHours: { monday: { open: "25:99", close: "", closed: false } } } }, invalid, (error) => { throw error; });
  assert.equal(invalid.statusCode, 400);
  assert.ok(invalid.body.errors.email);
  assert.ok(invalid.body.errors.mapLink);
  assert.ok(invalid.body.errors.openingHours);
});

test("gym profile rejects cross-tenant identifiers without writing", async (t) => {
  let writes = 0;
  stubMethod(t, prisma.gym, "findUnique", async () => baseGym());
  stubMethod(t, prisma.gym, "updateMany", async () => { writes += 1; return { count: 1 }; });
  const res = createResponse();
  await updateGymProfile({ gym: { id: gymA }, body: { gymName: "Gym A", gymId: gymB } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 400);
  assert.equal(writes, 0);
});

test("gym profile permission middleware rejects unauthenticated and member requests", () => {
  const { requirePermission } = require("../middleware/permissionMiddleware");
  const middleware = requirePermission("settings:manage");
  const unauthenticated = createResponse();
  middleware({}, unauthenticated, () => assert.fail("Unauthenticated request must not proceed"));
  assert.equal(unauthenticated.statusCode, 401);
  const member = createResponse();
  middleware({ user: { role: "GYM_MEMBER" } }, member, () => assert.fail("Member request must not proceed"));
  assert.equal(member.statusCode, 403);
});

test("legacy opening hours are normalized to the profile form's strict request format", async (t) => {
  stubMethod(t, prisma.gym, "findUnique", async () => baseGym({ websiteSettings: { businessHours: { monday: { opening: "06:00", closing: "22:00", oldField: true }, sunday: "Closed", legacyDay: "ignored" } } }));
  const res = createResponse();
  await getGymWebsiteSettings({ gym: { id: gymA } }, res, (error) => { throw error; });
  assert.deepEqual(res.body.profile.openingHours.monday, { open: "06:00", close: "22:00", closed: false });
  assert.deepEqual(res.body.profile.openingHours.sunday, { open: "", close: "", closed: false });
  assert.equal("legacyDay" in res.body.profile.openingHours, false);
});

test("public website link is withheld until HTTPS serves this published gym's content", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "deployment-test-secret-with-at-least-32-characters";
  t.after(() => previousSecret === undefined ? delete process.env.JWT_SECRET : process.env.JWT_SECRET = previousSecret);
  stubMethod(t, dns, "lookup", async () => [{ address: "8.8.8.8", family: 4 }]);
  stubMethod(t, prisma.gym, "findUnique", async () => ({ slug: "gym-a", websitePublishedAt: new Date() }));
  stubMethod(t, prisma.gymDomain, "findFirst", async () => ({ hostname: "gym-a.example.test", status: "active", verifiedAt: new Date(), activatedAt: new Date() }));
  stubMethod(t, https, "request", (url, options, callback) => {
    assert.equal(url.hostname, "gym-a.example.test");
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.servername, "gym-a.example.test");
    const request = new EventEmitter();
    request.destroy = (error) => request.emit("error", error);
    request.end = () => {
      const response = new EventEmitter();
      response.statusCode = 200;
      process.nextTick(() => {
        callback(response);
        response.emit("data", Buffer.from(JSON.stringify({ success: true, gym: { slug: "gym-a" } })));
        response.emit("end");
      });
    };
    return request;
  });
  const result = await verifyWebsiteDeployment({ hostname: "gym-a.example.test", expectedSlug: "gym-a" });
  assert.deepEqual(result, { dns: true, https: true, correctGymContent: true, live: true, error: null });
});

test("owner-facing public website link remains pending if deployment verification fails", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "deployment-test-secret-with-at-least-32-characters";
  t.after(() => previousSecret === undefined ? delete process.env.JWT_SECRET : process.env.JWT_SECRET = previousSecret);
  stubMethod(t, dns, "lookup", async () => [{ address: "8.8.8.8", family: 4 }]);
  stubMethod(t, https, "request", () => { throw new Error("TLS unavailable"); });
  stubMethod(t, prisma.gym, "findUnique", async () => ({ slug: "gym-a", websitePublishedAt: new Date() }));
  stubMethod(t, prisma.gymDomain, "findFirst", async () => ({ hostname: "gym-a.example.test", status: "active", verifiedAt: new Date(), activatedAt: new Date() }));
  const res = createResponse();
  const next = (error) => { throw error; };
  const { getOwnerPublicWebsiteLink } = require("./gymWebsiteController");
  await getOwnerPublicWebsiteLink({ gym: { id: gymA } }, res, next);
  assert.equal(res.body.publicUrl, null);
  assert.equal(res.body.deployment.live, false);
});

test("tenant website editor APIs reject owner dashboard access", () => {
  const res = createResponse();
  denyTenantWebsiteManagement({ user: { role: "GYM_OWNER" } }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, "PLATFORM_ADMIN_REQUIRED");
});

test("website settings save into the private draft rather than the published site", async (t) => {
  let updateArgs;
  stubMethod(t, prisma.gym, "findUnique", async () => baseGym());
  stubMethod(t, prisma.gym, "updateMany", async (args) => { updateArgs = args; return { count: 1 }; });
  const res = createResponse();
  await updateGymWebsiteSettings({ gym: { id: gymA }, body: { headline: "Train Strong", primaryColor: "#112233" } }, res, (error) => { throw error; });
  assert.deepEqual(updateArgs.where, { id: gymA });
  assert.equal(updateArgs.data.websiteSettings, undefined);
  assert.equal(updateArgs.data.websiteDraft.settings.headline, "Train Strong");
  assert.equal(res.body.draftStatus.hasUnpublishedChanges, true);
});

test("facilities and trainer content accepts valid CRUD data and stays tenant scoped", async (t) => {
  let updateArgs;
  stubMethod(t, prisma.gym, "findUnique", async () => baseGym());
  stubMethod(t, prisma.gym, "updateMany", async (args) => { updateArgs = args; return { count: 1 }; });
  const res = createResponse();
  await updateWebsiteContent({ gym: { id: gymA }, body: {
    facilities: [{ name: "Cardio", description: "Treadmills", displayOrder: 1, isActive: true }],
    trainers: [{ name: "Riya", specialization: "Strength", contact: "trainer@gym.test", showContact: false, displayOrder: 0, isActive: true }],
  } }, res, (error) => { throw error; });
  assert.deepEqual(updateArgs.where, { id: gymA });
  assert.match(updateArgs.data.websiteDraft.facilities[0].id, /^[\w-]+$/);
  assert.equal(updateArgs.data.websiteDraft.trainers[0].showContact, false);
  assert.equal(res.statusCode, 200);
});

test("gallery metadata cannot edit an image absent from this gym draft", async (t) => {
  let writes = 0;
  stubMethod(t, prisma.gym, "findUnique", async () => baseGym());
  stubMethod(t, prisma.gym, "updateMany", async () => { writes += 1; return { count: 1 }; });
  const res = createResponse();
  await updateWebsiteContent({ gym: { id: gymA }, body: { gallery: [{ id: "foreign-image", caption: "x", alt: "x", displayOrder: 0, isActive: true }] } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 404);
  assert.equal(writes, 0);
});

test("R2 uploads use tenant-specific draft keys and do not publish immediately", async (t) => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ1sAAAAASUVORK5CYII=", "base64");
  let updateArgs;
  let objectKey;
  stubMethod(t, prisma.gym, "findUnique", async () => baseGym());
  stubMethod(t, prisma.gym, "updateMany", async (args) => { updateArgs = args; return { count: 1 }; });
  stubMethod(t, storage, "putObject", async ({ key }) => { objectKey = key; });
  stubMethod(t, storage, "createDownloadUrl", async () => ({ url: "https://signed.invalid/image", expiresIn: 300 }));
  const res = createResponse();
  await uploadGymMedia({ gym: { id: gymA }, params: { kind: "gallery" }, body: { gymId: gymB }, files: [{ buffer: png, size: png.length, mimetype: "image/png", originalname: "gallery.png" }] }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 201);
  assert.ok(objectKey.startsWith(`gyms/${gymA}/gallery/`));
  assert.equal(updateArgs.where.id, gymA);
  assert.equal(updateArgs.data.websiteSettings, undefined);
  assert.equal(updateArgs.data.websiteDraft.settings.media.gallery[0].key, objectKey);
});

test("media deletion rejects another gym's asset without deleting it", async (t) => {
  let deleted = 0;
  stubMethod(t, prisma.gym, "findUnique", async () => baseGym({
    websiteDraft: { settings: { media: { gallery: [{ id: "foreign", key: `gyms/${gymB}/gallery/image.png` }] } } },
  }));
  stubMethod(t, storage, "deleteObject", async () => { deleted += 1; });
  const res = createResponse();
  await deleteGymMedia({ gym: { id: gymA }, params: { kind: "gallery", assetId: "foreign" } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 404);
  assert.equal(deleted, 0);
});

test("publish copies the validated draft into the public fields and clears the draft", async (t) => {
  const gym = baseGym({ websiteDraft: {
    profile: { gymName: "Gym A Updated", email: "owner@gym-a.test", phone: "1234567890", address: { city: "Pune", country: "India" }, openingHours: { monday: { open: "06:00", close: "20:00", closed: false } }, closedDays: [], holidayClosure: "" },
    settings: { headline: "New headline", aboutContent: "New story", media: { gallery: [] } },
    facilities: [{ id: "active", name: "Weights", description: "", isActive: true, displayOrder: 0 }, { id: "hidden", name: "Hidden", isActive: false, displayOrder: 1 }], trainers: [],
  } });
  let updateArgs;
  let auditArgs;
  stubMethod(t, prisma.gym, "findUnique", async () => gym);
  stubMethod(t, prisma, "$transaction", async (callback) => callback({
    gym: { update: async (args) => { updateArgs = args; return { id: gymA, gymName: "Gym A Updated", websitePublishedAt: new Date() }; } },
    platformAuditLog: { create: async (args) => { auditArgs = args; } },
  }));
  const res = createResponse();
  await publishGymWebsite({ gym: { id: gymA }, platformAdmin: { id: "dddddddddddddddddddddddd" } }, res, (error) => { throw error; });
  assert.equal(updateArgs.where.id, gymA);
  assert.equal(updateArgs.data.gymName, "Gym A Updated");
  assert.equal(updateArgs.data.websiteDraft, null);
  assert.equal(updateArgs.data.websiteSettings.headline, "New headline");
  assert.deepEqual(updateArgs.data.websiteSettings.facilities.map((item) => item.name), ["Weights"]);
  assert.equal(res.statusCode, 200);
  assert.equal(auditArgs.data.action, "gym.website.published");
  assert.equal(auditArgs.data.platformAdminId, "dddddddddddddddddddddddd");
});

test("public site reads published settings only and filters to public-safe content and plans", async (t) => {
  let gymQuery;
  let plansQuery;
  stubMethod(t, prisma.gym, "findUnique", async (args) => {
    gymQuery = args;
    return { id: gymA, gymName: "Published name", slug: "gym-a", email: "public@gym.test", phone: "1234567890", address: { city: "Pune", secretInternalField: "do-not-return" }, logo: "", websiteSettings: {
      description: "Published copy", facilities: [{ id: "f1", name: "Weights", isActive: true }, { id: "f2", name: "Private", isActive: false }],
      trainers: [{ id: "t1", name: "Riya", contact: "private", showContact: false, isActive: true }], media: {},
    }, websiteDraft: { profile: { gymName: "Unpublished name" }, settings: { description: "Private draft" } } };
  });
  stubMethod(t, prisma.membershipPlan, "findMany", async (args) => { plansQuery = args; return []; });
  const res = createResponse();
  await getPublicGymSite({ gym: { id: gymA } }, res, (error) => { throw error; });
  assert.equal(gymQuery.select.websiteDraft, undefined);
  assert.deepEqual(plansQuery.where, { gymId: gymA, status: "active", isPublic: true });
  assert.equal(res.body.gym.name, "Published name");
  assert.equal(res.body.settings.description, "Published copy");
  assert.deepEqual(res.body.settings.facilities.map((item) => item.name), ["Weights"]);
  assert.equal("contact" in res.body.settings.trainers[0], false);
  assert.equal("secretInternalField" in res.body.gym.address, false);
  assert.equal("websiteDraft" in res.body, false);
});

test("owner settings response identifies published state without exposing R2 keys", async (t) => {
  stubMethod(t, prisma.gym, "findUnique", async () => baseGym({ websiteDraft: { settings: { headline: "Draft title", media: { gallery: [] } } } }));
  const res = createResponse();
  await getGymWebsiteSettings({ gym: { id: gymA } }, res, (error) => { throw error; });
  assert.equal(res.body.draftStatus.hasUnpublishedChanges, true);
  assert.equal(res.body.settings.headline, "Draft title");
  assert.equal(JSON.stringify(res.body).includes("/branding/"), false);
});
