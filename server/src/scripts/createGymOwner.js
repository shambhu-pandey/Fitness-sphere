require("dotenv").config();

const { prisma, disconnectPrisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");
const bcrypt = require("bcryptjs");
const readline = require("readline");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

const ask = (question) =>
  new Promise((resolve) => rl.question(question, resolve));

const createOwner = async () => {
  try {
    const name = await ask("Owner name: ");
    const email = await ask("Owner email: ");
    const password = await ask("Owner password: ");

    if (!name.trim() || !email.trim() || password.length < 12) {
      throw new Error(
        "Name and email are required. Password must be at least 12 characters."
      );
    }

    const gym = await prisma.gym.findUnique({
      where: { slug: "bmw-gym" },
      select: { id: true },
    });

    if (!gym) {
      throw new Error("BMW Gym tenant not found.");
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await prisma.user.findUnique({
      where: {
        gymId_email: {
          gymId: gym.id,
          email: normalizedEmail,
        },
      },
      select: { id: true },
    });

    if (existingUser) {
      throw new Error("A user with this email already exists in BMW Gym.");
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const owner = await prisma.user.create({
      data: {
        id: generateObjectId(),
        gymId: gym.id,
        name: name.trim(),
        email: normalizedEmail,
        passwordHash,
        role: "GYM_OWNER",
        permissions: [],
        status: "active",
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
      },
    });

    console.log("\nBMW Gym owner created successfully!");
    console.log(owner);
  } catch (error) {
    console.error("\nOwner creation failed.", {
      code: error.code || error.name || "OWNER_CREATION_FAILED",
    });
    process.exitCode = 1;
  } finally {
    rl.close();
    await disconnectPrisma();
  }
};

createOwner();
