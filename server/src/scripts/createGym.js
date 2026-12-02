
require("dotenv").config();

const mongoose = require("mongoose");
const Gym = require("../models/Gym");

const createGym = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI);

    const gymData = {
      gymName: "BMW Gym",
      slug: "bmw-gym",
      email: "bmwgym@example.com",
      address: {
        city: "Sasaram",
        state: "Bihar",
        country: "India",
      },
      timezone: "Asia/Kolkata",
      status: "active",
    };

    const gym = await Gym.findOneAndUpdate(
      { slug: gymData.slug },
      { $setOnInsert: gymData },
      { new: true, upsert: true, runValidators: true }
    );

    console.log("Gym tenant ready:");
    console.log({
      id: gym._id.toString(),
      name: gym.gymName,
      slug: gym.slug,
      status: gym.status,
    });
  } catch (error) {
    console.error("Gym creation failed:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

createGym();
