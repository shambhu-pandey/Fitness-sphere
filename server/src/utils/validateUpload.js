const path = require("node:path");

const IMAGE_LIMIT_BYTES = 5 * 1024 * 1024;
const DOCUMENT_LIMIT_BYTES = 10 * 1024 * 1024;

const POLICIES = {
  logos: { maxBytes: IMAGE_LIMIT_BYTES, mimeTypes: ["image/jpeg", "image/png", "image/webp"] },
  members: { maxBytes: IMAGE_LIMIT_BYTES, mimeTypes: ["image/jpeg", "image/png", "image/webp"] },
  trainers: { maxBytes: IMAGE_LIMIT_BYTES, mimeTypes: ["image/jpeg", "image/png", "image/webp"] },
  gallery: { maxBytes: IMAGE_LIMIT_BYTES, mimeTypes: ["image/jpeg", "image/png", "image/webp"] },
  documents: { maxBytes: DOCUMENT_LIMIT_BYTES, mimeTypes: ["application/pdf"] },
};

const MIME_EXTENSIONS = {
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "application/pdf": [".pdf"],
};

let fileTypeModule;

const validationError = (status, code, message) =>
  Object.assign(new Error(message), { status, code });

const getFileType = async (buffer) => {
  fileTypeModule ||= import("file-type");
  return (await fileTypeModule).fileTypeFromBuffer(buffer);
};

const validateUpload = async (file, category) => {
  const policy = POLICIES[category];
  if (!policy) {
    throw validationError(400, "INVALID_FILE_CATEGORY", "Unsupported file category.");
  }
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw validationError(400, "FILE_REQUIRED", "Choose a file to upload.");
  }
  if (file.size > policy.maxBytes) {
    throw validationError(413, "FILE_TOO_LARGE", "The file exceeds the size limit.");
  }

  const detected = await getFileType(file.buffer);
  const claimedExtension = path.extname(file.originalname || "").toLowerCase();
  const valid = detected &&
    policy.mimeTypes.includes(detected.mime) &&
    file.mimetype === detected.mime &&
    MIME_EXTENSIONS[detected.mime]?.includes(claimedExtension);

  if (!valid) {
    throw validationError(
      415,
      "UNSUPPORTED_FILE_TYPE",
      "The file type, content, and extension must match an allowed format."
    );
  }

  return {
    contentType: detected.mime,
    extension: detected.ext === "jpeg" ? "jpg" : detected.ext,
    maxBytes: policy.maxBytes,
  };
};

module.exports = {
  DOCUMENT_LIMIT_BYTES,
  IMAGE_LIMIT_BYTES,
  POLICIES,
  validateUpload,
};
