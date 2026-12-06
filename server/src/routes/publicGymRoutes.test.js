const assert = require("node:assert/strict");
const express = require("express");
const test = require("node:test");
const { prisma } = require("../config/prisma");
const publicGymRoutes = require("./publicGymRoutes");
const { stubMethod } = require("../tests/runtimeTestUtils");

const withPublicGymServer = async (t, gym, callback) => {
  const tenantSlug = gym.slug;
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  t.after(() => {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  });

  stubMethod(t, prisma.gym, "findUnique", async (args) => {
    assert.equal(args.where.slug, tenantSlug);
    assert.deepEqual(args.select, {
      id: true,
      gymName: true,
      slug: true,
      status: true,
      timezone: true,
      email: true,
      phone: true,
      address: true,
      logo: true,
      websiteSettings: true,
      websitePublishedAt: true,
      saasSubscription: {
        select: {
          status: true,
          trialEndAt: true,
          currentPeriodEnd: true,
          gracePeriodEndAt: true,
        },
      },
    });
    return gym;
  });

  const app = express();
  app.use("/", publicGymRoutes);
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/`, {
      headers: { "X-Tenant-Slug": tenantSlug },
    });
    await callback(response);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
};

test("public gym endpoint returns only the established public fields", async (t) => {
  await withPublicGymServer(t, {
    id: "aaaaaaaaaaaaaaaaaaaaaaaa",
    gymName: "BMW Gym",
    slug: "bmw-gym",
    status: "active",
    timezone: "Asia/Kolkata",
    email: null,
    phone: null,
    address: null,
    logo: "",
    websiteSettings: {},
    websitePublishedAt: new Date(),
    saasSubscription: {
      status: "active",
      currentPeriodEnd: null,
    },
  }, async (response) => {
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      success: true,
      gym: {
        id: "aaaaaaaaaaaaaaaaaaaaaaaa",
        name: "BMW Gym",
        slug: "bmw-gym",
        timezone: "Asia/Kolkata",
        status: "active",
      },
    });
  });
});

test("public gym endpoint does not expose suspended tenants", async (t) => {
  await withPublicGymServer(t, {
    id: "aaaaaaaaaaaaaaaaaaaaaaaa",
    gymName: "BMW Gym",
    slug: "suspended-gym",
    status: "suspended",
    timezone: "Asia/Kolkata",
    email: null,
    phone: null,
    address: null,
    logo: "",
    websiteSettings: {},
    websitePublishedAt: new Date(),
    saasSubscription: {
      status: "active",
      currentPeriodEnd: null,
    },
  }, async (response) => {
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {
      success: false,
      message: "This gym account is currently suspended",
    });
  });
});

test("public gym endpoint hides an unpublished gym website", async (t) => {
  await withPublicGymServer(t, {
    id: "aaaaaaaaaaaaaaaaaaaaaaaa", gymName: "BMW Gym", slug: "draft-gym", status: "active",
    timezone: "Asia/Kolkata", email: null, phone: null, address: null, logo: "", websiteSettings: {},
    websitePublishedAt: null, saasSubscription: { status: "active", currentPeriodEnd: null },
  }, async (response) => {
    assert.equal(response.status, 404);
    assert.equal((await response.json()).code, "WEBSITE_NOT_PUBLISHED");
  });
});
