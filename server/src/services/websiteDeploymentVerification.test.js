const assert = require("node:assert/strict");
const test = require("node:test");
const { isPublicAddress } = require("./websiteDeploymentVerification");

test("domain verification only probes public IP addresses", () => {
  for (const address of ["127.0.0.1", "10.0.0.4", "172.20.1.1", "192.168.1.2", "169.254.10.2", "192.0.2.4", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1"]) {
    assert.equal(isPublicAddress(address), false, `${address} must not be probed`);
  }
  for (const address of ["8.8.8.8", "1.1.1.1", "2001:4860:4860::8888"]) assert.equal(isPublicAddress(address), true);
  assert.equal(isPublicAddress("not-an-ip"), false);
});
