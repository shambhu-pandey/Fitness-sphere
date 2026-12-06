const { z } = require("zod");

const platformLoginSchema = z.object({
  email: z.string().trim().email().max(150).transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(128),
});

module.exports = { platformLoginSchema };
