const { z } = require("zod");

const reportQuerySchema = z.object({
  period: z.enum(["week", "month", "year"]).default("month"),
}).strict();

module.exports = { reportQuerySchema };
