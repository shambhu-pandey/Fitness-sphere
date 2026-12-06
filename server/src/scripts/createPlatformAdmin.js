require("dotenv").config({ quiet: true });
const bcrypt = require("bcryptjs");
const { z } = require("zod");
const { prisma } = require("../config/prisma");
const generateObjectId = require("../utils/generateObjectId");

const inputSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150).transform((value) => value.toLowerCase()),
  password: z.string().min(14).max(128),
});

const main = async () => {
  const parsed = inputSchema.safeParse({
    name: process.env.PLATFORM_ADMIN_NAME,
    email: process.env.PLATFORM_ADMIN_EMAIL,
    password: process.env.PLATFORM_ADMIN_PASSWORD,
  });
  if (!parsed.success) {
    throw new Error("Set PLATFORM_ADMIN_NAME, PLATFORM_ADMIN_EMAIL, and a 14+ character PLATFORM_ADMIN_PASSWORD before running this bootstrap.");
  }

  const existing = await prisma.platformAdmin.findUnique({ where: { email: parsed.data.email }, select: { id: true } });
  if (existing) throw new Error("A platform administrator with that email already exists; no account was changed.");

  const passwordHash = await bcrypt.hash(parsed.data.password, 12);
  await prisma.platformAdmin.create({
    data: {
      id: generateObjectId(),
      name: parsed.data.name,
      email: parsed.data.email,
      passwordHash,
    },
  });
  process.stdout.write("Platform administrator created. Remove the bootstrap credentials from the process environment.\n");
};

main()
  .catch((error) => {
    process.stderr.write(`${error.message || "Platform administrator bootstrap failed."}\n`);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
