
require("dotenv").config();

const mongoose = require("mongoose");
const Gym = require("../models/Gym");
const User = require("../models/User");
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

    await mongoose.connect(process.env.MONGODB_URI);

    const gym = await Gym.findOne({ slug: "bmw-gym" });

    if (!gym) {
      throw new Error("BMW Gym tenant not found.");
    }

    const normalizedEmail = email.trim().toLowerCase();

    const existingUser = await User.findOne({
      gymId: gym._id,
      email: normalizedEmail,
    });

    if (existingUser) {
      throw new Error("A user with this email already exists in BMW Gym.");
    }

    const passwordHash = await User.hashPassword(password);

    const owner = await User.create({
      gymId: gym._id,
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: "GYM_OWNER",
      status: "active",
    });

    console.log("\nBMW Gym owner created successfully!");
    console.log({
      id: owner._id.toString(),
      name: owner.name,
      email: owner.email,
      role: owner.role,
    });
  } catch (error) {
    console.error("\nOwner creation failed:", error.message);
    process.exitCode = 1;
  } finally {
    rl.close();
    await mongoose.disconnect();
  }
};

createOwner();
