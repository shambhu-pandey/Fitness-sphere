const {
  DeleteObjectCommand,
  CopyObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
} = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const { getR2Bucket, getR2Client } = require("../config/r2");

const DOWNLOAD_URL_TTL_SECONDS = 5 * 60;

const storageError = (error) => {
  if (error?.$metadata?.httpStatusCode === 404 || error?.name === "NotFound" || error?.name === "NoSuchKey") {
    return Object.assign(new Error("File not found."), {
      status: 404,
      code: "R2_OBJECT_NOT_FOUND",
    });
  }

  return Object.assign(new Error("File storage is temporarily unavailable."), {
    status: 502,
    code: "R2_OPERATION_FAILED",
  });
};

const runR2Operation = async (operation) => {
  try {
    return await operation(getR2Client(), getR2Bucket());
  } catch (error) {
    if (["R2_NOT_CONFIGURED", "R2_OBJECT_NOT_FOUND", "R2_OPERATION_FAILED"].includes(error?.code)) {
      throw error;
    }
    throw storageError(error);
  }
};

const checkR2Connection = () => runR2Operation((client, bucket) =>
  client.send(new HeadBucketCommand({ Bucket: bucket }))
);

const putObject = ({ key, body, contentType }) => runR2Operation((client, bucket) =>
  client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: body,
    ContentLength: body.length,
    ContentType: contentType,
    CacheControl: "private, max-age=0, no-cache",
  }))
);

const headObject = (key) => runR2Operation((client, bucket) =>
  client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
);

const createDownloadUrl = (key, contentType) => runR2Operation(async (client, bucket) => {
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
    ...(contentType ? { ResponseContentType: contentType } : {}),
    ResponseContentDisposition: "inline",
  });
  const url = await getSignedUrl(client, command, { expiresIn: DOWNLOAD_URL_TTL_SECONDS });
  return { url, expiresIn: DOWNLOAD_URL_TTL_SECONDS };
});

const deleteObject = (key) => runR2Operation((client, bucket) =>
  client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
);

const copyObject = ({ sourceKey, destinationKey, contentType }) => runR2Operation((client, bucket) =>
  client.send(new CopyObjectCommand({
    Bucket: bucket,
    Key: destinationKey,
    CopySource: `${bucket}/${sourceKey.split("/").map(encodeURIComponent).join("/")}`,
    ...(contentType ? { ContentType: contentType, MetadataDirective: "REPLACE" } : {}),
    CacheControl: "private, max-age=0, no-cache",
  }))
);

module.exports = {
  DOWNLOAD_URL_TTL_SECONDS,
  checkR2Connection,
  copyObject,
  createDownloadUrl,
  deleteObject,
  headObject,
  putObject,
};
