const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { inflateSync } = require("node:zlib");
const path = require("node:path");
const dotenv = require("dotenv");
const jwt = require("jsonwebtoken");
const { fileTypeFromBuffer } = require("file-type");

dotenv.config({ path: path.resolve(__dirname, "../../.env"), quiet: true });

const { prisma, connectPrisma, disconnectPrisma } = require("../config/prisma");
const { getR2Bucket, getR2Client } = require("../config/r2");
const { DeleteObjectCommand, HeadBucketCommand, HeadObjectCommand } = require("@aws-sdk/client-s3");
const { createPngFixture, crc32 } = require("../tests/pngFixture");

const API_BASE = process.env.R2_TEST_API_BASE || "http://127.0.0.1:5000/api/v1";
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const crcTable = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? (0xedb88320 ^ (crc >>> 1)) : (crc >>> 1);
  return crc >>> 0;
});

const verifyPng = (buffer) => {
  assert.ok(buffer.subarray(0, 8).equals(PNG_SIGNATURE), "PNG signature matches");
  let offset = 8;
  let width = 0;
  let height = 0;
  const imageData = [];
  let foundEnd = false;

  while (offset < buffer.length) {
    const size = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + size;
    const expectedCrc = buffer.readUInt32BE(dataEnd);
    assert.equal(crc32(buffer.subarray(offset + 4, dataEnd)), expectedCrc, `PNG ${type} checksum matches`);

    if (type === "IHDR") {
      width = buffer.readUInt32BE(dataStart);
      height = buffer.readUInt32BE(dataStart + 4);
    } else if (type === "IDAT") {
      imageData.push(buffer.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      foundEnd = true;
      assert.equal(dataEnd + 4, buffer.length, "PNG ends after IEND");
      break;
    }
    offset = dataEnd + 4;
  }

  assert.equal(foundEnd, true, "PNG has IEND chunk");
  assert.ok(width > 0 && height > 0, "PNG dimensions are nonzero");
  assert.ok(inflateSync(Buffer.concat(imageData)).length > 0, "PNG image data decompresses");
  return { width, height };
};

const apiRequest = (method, path, { token, tenantSlug, body } = {}) => {
  const headers = {};
  if (tenantSlug) headers["X-Tenant-Slug"] = tenantSlug;
  if (token) headers.Cookie = `accessToken=${token}`;
  return fetch(`${API_BASE}${path}`, { method, headers, body });
};

const uploadRequest = async ({ category, fileBuffer, contentType, filename, token, tenantSlug }) => {
  const form = new FormData();
  form.append("file", new Blob([fileBuffer], { type: contentType }), filename);
  return apiRequest("POST", `/files/${category}`, { token, tenantSlug, body: form });
};

const assertResponse = (response, expected, check) => {
  assert.equal(response.status, expected, `${check} returned HTTP ${response.status}`);
};

const run = async () => {
  const checks = {};
  let temporaryKey;
  let storageConfig;

  try {
    if (getR2Bucket() !== "bmw-gym-storage") {
      throw new Error("The configured R2 bucket did not match the required test bucket.");
    }
    storageConfig = { endpoint: process.env.R2_ENDPOINT };
    await connectPrisma();
    await getR2Client().send(new HeadBucketCommand({ Bucket: getR2Bucket() }));
    checks.r2BucketConnection = "PASS";

    const gym = await prisma.gym.findFirst({
      where: { status: "active" },
      select: { id: true, slug: true },
    });
    assert.ok(gym, "an active tenant is available");
    const owner = await prisma.user.findFirst({
      where: { gymId: gym.id, role: "GYM_OWNER", status: "active" },
      select: { id: true, gymId: true },
    });
    assert.ok(owner, "an active gym owner is available for the authenticated integration test");
    assert.ok(process.env.JWT_SECRET, "JWT secret is configured");
    const token = jwt.sign({ userId: owner.id, gymId: owner.gymId }, process.env.JWT_SECRET, { expiresIn: "5m" });

    const unauthorized = await apiRequest("POST", "/files/documents", { tenantSlug: gym.slug });
    assertResponse(unauthorized, 401, "unauthorized upload");
    checks.unauthorizedAccess = "PASS (HTTP 401)";

    const foreignGym = await prisma.gym.findFirst({
      where: { id: { not: gym.id } },
      select: { id: true },
    });
    const foreignGymId = foreignGym?.id || "ffffffffffffffffffffffff";
    const foreignKey = `gyms/${foreignGymId}/gallery/${crypto.randomUUID()}.png`;
    const crossTenantRead = await apiRequest(
      "GET",
      `/files/gallery/download?key=${encodeURIComponent(foreignKey)}`,
      { token, tenantSlug: gym.slug }
    );
    assertResponse(crossTenantRead, 404, "cross-tenant signed download request");
    const crossTenantDelete = await apiRequest(
      "DELETE",
      `/files/gallery?key=${encodeURIComponent(foreignKey)}`,
      { token, tenantSlug: gym.slug }
    );
    assertResponse(crossTenantDelete, 404, "cross-tenant delete request");
    const mismatchedToken = jwt.sign(
      { userId: owner.id, gymId: foreignGymId },
      process.env.JWT_SECRET,
      { expiresIn: "5m" }
    );
    const crossTenantUpload = await apiRequest("POST", "/files/documents", {
      token: mismatchedToken,
      tenantSlug: gym.slug,
    });
    assertResponse(crossTenantUpload, 401, "cross-tenant token request");
    checks.crossTenantIsolation = "PASS (foreign key HTTP 404; mismatched token HTTP 401)";

    const invalid = await uploadRequest({
      category: "gallery",
      fileBuffer: Buffer.from("not an image"),
      contentType: "image/png",
      filename: "invalid.png",
      token,
      tenantSlug: gym.slug,
    });
    assertResponse(invalid, 415, "invalid image rejection");
    checks.invalidFileType = "PASS (HTTP 415)";

    const oversizedBytes = Buffer.alloc(5 * 1024 * 1024 + 1);
    PNG_SIGNATURE.copy(oversizedBytes);
    const oversized = await uploadRequest({
      category: "gallery",
      fileBuffer: oversizedBytes,
      contentType: "image/png",
      filename: "oversized.png",
      token,
      tenantSlug: gym.slug,
    });
    assertResponse(oversized, 413, "oversized image rejection");
    checks.oversizedFile = "PASS (HTTP 413)";

    const image = createPngFixture();
    const uploaded = await uploadRequest({
      category: "gallery",
      fileBuffer: image,
      contentType: "image/png",
      filename: "r2-integration.png",
      token,
      tenantSlug: gym.slug,
    });
    assertResponse(uploaded, 201, "valid image upload");
    const uploadedBody = await uploaded.json();
    temporaryKey = uploadedBody.key;
    assert.ok(temporaryKey.startsWith(`gyms/${gym.id}/gallery/`), "object key is tenant-scoped");
    assert.ok(uploadedBody.expiresInSeconds > 0 && uploadedBody.expiresInSeconds <= 300);
    checks.upload = "PASS (private bucket object uploaded under tenant prefix)";

    const signedDownload = await fetch(uploadedBody.downloadUrl);
    assertResponse(signedDownload, 200, "presigned image download");
    const downloadedImage = Buffer.from(await signedDownload.arrayBuffer());
    assert.equal((await fileTypeFromBuffer(downloadedImage))?.mime, "image/png");
    const dimensions = verifyPng(downloadedImage);
    assert.deepEqual(dimensions, { width: 1, height: 1 });
    checks.presignedDownload = "PASS (HTTP 200; PNG signature, chunks, checksums, and compressed image data valid)";

    const endpoint = storageConfig.endpoint.replace(/\/$/, "");
    const unsignedUrl = `${endpoint}/${encodeURIComponent(getR2Bucket())}/${temporaryKey.split("/").map(encodeURIComponent).join("/")}`;
    const publicAttempt = await fetch(unsignedUrl);
    assert.ok(publicAttempt.status >= 400, "the R2 S3 endpoint does not publicly serve the object");
    checks.bucketPrivacy = `PASS (unsigned object request returned HTTP ${publicAttempt.status})`;

    const removed = await apiRequest(
      "DELETE",
      `/files/gallery?key=${encodeURIComponent(temporaryKey)}`,
      { token, tenantSlug: gym.slug }
    );
    assertResponse(removed, 200, "object deletion");
    try {
      await getR2Client().send(new HeadObjectCommand({ Bucket: getR2Bucket(), Key: temporaryKey }));
      throw new Error("Deleted object still exists in R2.");
    } catch (error) {
      assert.ok(error?.$metadata?.httpStatusCode === 404 || error?.name === "NotFound" || error?.name === "NoSuchKey");
    }
    temporaryKey = null;
    checks.deletion = "PASS (API delete succeeded and R2 HeadObject confirmed absence)";

    console.log(JSON.stringify({
      status: "PASS",
      bucket: "bmw-gym-storage",
      checks,
      temporaryObjectsRemaining: 0,
    }, null, 2));
  } catch (error) {
    console.error(JSON.stringify({
      status: "FAIL",
      code: error?.code || error?.name || "INTEGRATION_FAILED",
      message: "R2 integration verification failed; credentials and storage details are redacted.",
      checks,
      cleanupAttempted: Boolean(temporaryKey),
    }, null, 2));
    process.exitCode = 1;
  } finally {
    if (temporaryKey) {
      try {
        await getR2Client().send(new DeleteObjectCommand({ Bucket: getR2Bucket(), Key: temporaryKey }));
      } catch {
        console.error("R2 temporary object cleanup failed; no object key or credentials were logged.");
      }
    }
    await disconnectPrisma().catch(() => {});
  }
};

run();
