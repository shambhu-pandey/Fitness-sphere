const { S3Client } = require("@aws-sdk/client-s3");

let client;

const getR2Config = () => {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, R2_ENDPOINT } =
    process.env;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET_NAME || !R2_ENDPOINT) {
    throw Object.assign(new Error("File storage is not configured."), {
      status: 503,
      code: "R2_NOT_CONFIGURED",
    });
  }

  let endpoint;
  try {
    endpoint = new URL(R2_ENDPOINT);
  } catch {
    throw Object.assign(new Error("File storage is not configured."), {
      status: 503,
      code: "R2_NOT_CONFIGURED",
    });
  }

  if (
    endpoint.protocol !== "https:" ||
    endpoint.hostname.toLowerCase() !== `${R2_ACCOUNT_ID.toLowerCase()}.r2.cloudflarestorage.com` ||
    endpoint.username || endpoint.password || endpoint.pathname !== "/" || endpoint.search || endpoint.hash
  ) {
    throw Object.assign(new Error("File storage is not configured."), {
      status: 503,
      code: "R2_NOT_CONFIGURED",
    });
  }

  return { bucket: R2_BUCKET_NAME, endpoint: endpoint.toString() };
};

const getR2Client = () => {
  if (!client) {
    const config = getR2Config();
    client = new S3Client({
      region: "auto",
      endpoint: config.endpoint,
      forcePathStyle: true,
      maxAttempts: 2,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
      },
    });
  }
  return client;
};

const getR2Bucket = () => getR2Config().bucket;

module.exports = { getR2Bucket, getR2Client };
