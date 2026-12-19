import { PrismaClient } from "@prisma/client";
import { applyBaseToolFits } from "./base-fits";

// Updates the base tools' fits in an existing database without reseeding it.
const prisma = new PrismaClient();

applyBaseToolFits(prisma)
  .then(({ assessed, removed }) => {
    console.log(`Base tool fits: ${assessed} assessed, ${removed} unsupported mappings removed.`);
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
