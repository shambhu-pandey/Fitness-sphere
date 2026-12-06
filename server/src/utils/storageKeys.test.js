const assert = require("node:assert/strict");
const test = require("node:test");
const { createApplicationMediaKey, createGymMediaKey, isGymMediaKey } = require("./storageKeys");

test("gym media keys are tenant and kind scoped", () => {
  const gymId = "a".repeat(24);
  const key = createGymMediaKey({ gymId, kind: "facility", extension: "webp" });
  assert.match(key, new RegExp(`^gyms/${gymId}/facilities/[a-f0-9-]+\\.webp$`));
  assert.equal(isGymMediaKey({ key, gymId, kind: "facility" }), true);
  assert.equal(isGymMediaKey({ key, gymId: "b".repeat(24), kind: "facility" }), false);
  assert.equal(isGymMediaKey({ key, gymId, kind: "gallery" }), false);
  const favicon = createGymMediaKey({ gymId, kind: "favicon", extension: "png" });
  assert.match(favicon, new RegExp(`^gyms/${gymId}/branding/favicon/[a-f0-9-]+\\.png$`));
  assert.equal(isGymMediaKey({ key: favicon, gymId, kind: "favicon" }), true);
});

test("application uploads remain in the private application prefix", () => {
  const id = "c".repeat(24);
  assert.match(createApplicationMediaKey({ applicationId: id, kind: "cover", extension: "jpg" }), new RegExp(`^applications/${id}/cover/`));
  assert.throws(() => createApplicationMediaKey({ applicationId: id, kind: "trainer", extension: "jpg" }));
});
