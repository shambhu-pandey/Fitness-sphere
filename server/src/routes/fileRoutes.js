const express = require("express");
const { deleteFile, getFileDownloadUrl, requireFilePermission, uploadFile } = require("../controllers/fileController");
const { resolveTenantAndProtect } = require("../middleware/authMiddleware");
const { upload } = require("../middleware/fileUploadMiddleware");
const { requireActiveGym, verifyUserTenant } = require("../middleware/tenantMiddleware");

const router = express.Router();

router.use(resolveTenantAndProtect, requireActiveGym, verifyUserTenant);
router.post("/:category", requireFilePermission("write"), upload.single("file"), uploadFile);
router.get("/:category/download", requireFilePermission("read"), getFileDownloadUrl);
router.delete("/:category", requireFilePermission("write"), deleteFile);

module.exports = router;
