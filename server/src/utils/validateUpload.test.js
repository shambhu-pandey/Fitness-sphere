const assert = require("node:assert/strict");
const test = require("node:test");
const { createPngFixture } = require("../tests/pngFixture");
const { validateUpload } = require("./validateUpload");
const { createStorageKey, isTenantStorageKey } = require("./storageKeys");

const gymId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const memberId = "bbbbbbbbbbbbbbbbbbbbbbbb";

test("upload validation checks detected bytes, MIME type, and extension", async () => {
  const buffer = createPngFixture();
  assert.deepEqual(await validateUpload({
    buffer,
    size: buffer.length,
    mimetype: "image/png",
    originalname: "profile.png",
  }, "members"), {
    contentType: "image/png",
    extension: "png",
    maxBytes: 5 * 1024 * 1024,
  });

  await assert.rejects(
    validateUpload({
      buffer,
      size: buffer.length,
      mimetype: "image/jpeg",
      originalname: "profile.jpg",
    }, "members"),
    (error) => error.status === 415
  );
});

test("upload validation rejects oversized files and image files in documents", async () => {
  const buffer = createPngFixture();
  await assert.rejects(
    validateUpload({
      buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
      size: 5 * 1024 * 1024 + 1,
      mimetype: "image/png",
      originalname: "large.png",
    }, "gallery"),
    (error) => error.status === 413
  );
  await assert.rejects(
    validateUpload({ buffer, size: buffer.length, mimetype: "image/png", originalname: "x.png" }, "documents"),
    (error) => error.status === 415
  );
});

test("storage keys are generated under tenant and resource prefixes", () => {
  const key = createStorageKey({ gymId, category: "members", resourceId: memberId, extension: "png" });
  assert.match(key, new RegExp(`^gyms/${gymId}/members/${memberId}/[0-9a-f-]+\\.png$`));
  assert.equal(isTenantStorageKey({ key, gymId, category: "members" }), true);
  assert.equal(isTenantStorageKey({ key, gymId: "cccccccccccccccccccccccc", category: "members" }), false);
  assert.equal(isTenantStorageKey({ key: `gyms/${gymId}/members/../secret.png`, gymId, category: "members" }), false);
});
