const crypto = require("node:crypto");

const VERIFICATION_WINDOW_SECONDS = 5 * 60;

const getKey = () => process.env.DOMAIN_VERIFICATION_SECRET || process.env.JWT_SECRET;
const signatureFor = (hostname, slug, issuedAt) => crypto
  .createHmac("sha256", getKey() || "")
  .update(`${hostname}\n${slug}\n${issuedAt}`)
  .digest("hex");

const createDomainVerificationToken = (hostname, slug, now = Date.now()) => {
  const issuedAt = Math.floor(now / 1000);
  return `${issuedAt}.${signatureFor(hostname, slug, issuedAt)}`;
};

const verifyDomainVerificationToken = (token, hostname, slug, now = Date.now()) => {
  if (!getKey() || typeof token !== "string") return false;
  const match = /^(\d{10})\.([a-f0-9]{64})$/.exec(token);
  if (!match) return false;
  const issuedAt = Number(match[1]);
  const currentTime = Math.floor(now / 1000);
  if (issuedAt > currentTime + 30 || currentTime - issuedAt > VERIFICATION_WINDOW_SECONDS) return false;
  const expected = Buffer.from(signatureFor(hostname, slug, issuedAt), "hex");
  const actual = Buffer.from(match[2], "hex");
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
};

module.exports = { createDomainVerificationToken, verifyDomainVerificationToken };
