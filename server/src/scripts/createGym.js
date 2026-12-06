require("dotenv").config();

const { prisma, disconnectPrisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");
const { ensureSaasSubscription } = require("../services/saasSubscriptionService");

const createGym = async () => {
  try {
    const gymData = {
      gymName: "BMW Gym",
      slug: "bmw-gym",
      email: "bmwgym@example.com",
      address: {
        street: "",
        city: "Sasaram",
        state: "Bihar",
        postalCode: "",
        country: "India",
      },
      timezone: "Asia/Kolkata",
      status: "active",
    };

    const gym = await prisma.gym.upsert({
      where: { slug: gymData.slug },
      update: {},
      create: {
        id: generateObjectId(),
        ...gymData,
      },
      select: {
        id: true,
        gymName: true,
        slug: true,
        status: true,
      },
    });

    await ensureSaasSubscription(gym.id);

    console.log("Gym tenant ready:");
    console.log(gym);
  } catch (error) {
    console.error("Gym creation failed.", {
      code: error.code || error.name || "GYM_CREATION_FAILED",
    });
    process.exitCode = 1;
  } finally {
    await disconnectPrisma();
  }
};

createGym();
