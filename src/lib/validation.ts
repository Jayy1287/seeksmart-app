import { z } from "zod";

export const pricingTypeSchema = z.enum(["FREE", "PAID", "FREEMIUM"]);
export const statusSchema = z.enum([
  "DRAFT",
  "PENDING_REVIEW",
  "PUBLISHED",
  "REJECTED",
  "ARCHIVED"
]);

const httpUrlSchema = (maxLength = 2048) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .url()
    .refine((value) => {
      try {
        const protocol = new URL(value).protocol;
        return protocol === "http:" || protocol === "https:";
      } catch {
        return false;
      }
    }, "URL must use http or https.");

export const toolSubmissionSchema = z.object({
  toolName: z.string().trim().min(2).max(120),
  websiteUrl: httpUrlSchema(),
  description: z.string().trim().min(20).max(1200),
  category: z.string().trim().min(2).max(80),
  pricingType: pricingTypeSchema,
  companyName: z.string().max(0).optional()
});

// Control characters (a null byte above all, which Postgres refuses) never belong in text
// from a form or an address; they are dropped before any length or emptiness check.
const stripControl = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");

const optionalTrimmedString = (maxLength: number) =>
  z.preprocess(
    (value) => {
      if (typeof value !== "string") {
        return value;
      }

      const trimmed = stripControl(value).trim();
      return trimmed.length > 0 ? trimmed : undefined;
    },
    z.string().max(maxLength).optional()
  );

const optionalHttpUrlSchema = z.preprocess(
  (value) => {
    if (typeof value !== "string") {
      return value;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  },
  httpUrlSchema(500).optional()
);

export const listToolsQuerySchema = z.object({
  q: optionalTrimmedString(120),
  category: optionalTrimmedString(80),
  pricing: z.preprocess(
    (value) => (value === "" ? undefined : value),
    pricingTypeSchema.optional()
  ),
  page: z.coerce.number().int().min(1).max(100).catch(1),
  limit: z.coerce.number().int().min(1).max(48).catch(24)
});

// Pages take whatever is in the address bar: a repeated parameter arrives as an
// array, a hand-typed filter may be lowercase, a pasted query may be long. The
// page tidies these up instead of failing; the API keeps the strict schema.
function firstText(value: unknown, maxLength: number) {
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first !== "string") return undefined;
  const trimmed = stripControl(first).trim().slice(0, maxLength).trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function parseToolsPageQuery(raw: Record<string, unknown>) {
  const pricing = firstText(raw.pricing, 20)?.toUpperCase();
  const number = (value: unknown, max: number, fallback: number) => {
    const parsed = Number(firstText(value, 10));
    return Number.isInteger(parsed) && parsed >= 1 && parsed <= max ? parsed : fallback;
  };

  return {
    q: firstText(raw.q, 120),
    category: firstText(raw.category, 80),
    pricing: pricingTypeSchema.safeParse(pricing).data,
    page: number(raw.page, 100, 1),
    limit: number(raw.limit, 48, 24)
  };
}

export const adminLoginSchema = z.object({
  password: z.string().min(1).max(1024)
});

export const adminSubmissionStatusSchema = z
  .enum(["PENDING", "APPROVED", "REJECTED", "SPAM"])
  .optional();

export const adminToolStatusSchema = statusSchema.optional();

const idListSchema = z.array(z.string().cuid()).max(20).default([]);

export const approveSubmissionSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: optionalTrimmedString(120),
  shortDescription: z.string().trim().min(20).max(220),
  longDescription: optionalTrimmedString(2000),
  websiteUrl: httpUrlSchema(),
  categoryId: optionalTrimmedString(120),
  categoryName: optionalTrimmedString(80),
  pricingType: pricingTypeSchema,
  hasFreePlan: z.coerce.boolean().default(false),
  isVerified: z.coerce.boolean().default(false),
  isFeatured: z.coerce.boolean().default(false),
  metaTitle: optionalTrimmedString(120),
  metaDescription: optionalTrimmedString(220),
  featureIds: idListSchema,
  useCaseIds: idListSchema,
  reviewNote: optionalTrimmedString(500)
}).refine((value) => value.categoryId || value.categoryName, {
  message: "Choose an existing category or enter a new category.",
  path: ["categoryId"]
});

export const rejectSubmissionSchema = z.object({
  reason: z.string().trim().min(5).max(500)
});

export const updateAdminToolSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(120),
  shortDescription: z.string().trim().min(20).max(220),
  longDescription: optionalTrimmedString(2000),
  websiteUrl: httpUrlSchema(),
  logoUrl: optionalHttpUrlSchema,
  categoryId: z.string().cuid(),
  pricingType: pricingTypeSchema,
  hasFreePlan: z.coerce.boolean().default(false),
  isVerified: z.coerce.boolean().default(false),
  isFeatured: z.coerce.boolean().default(false),
  status: statusSchema,
  metaTitle: optionalTrimmedString(120),
  metaDescription: optionalTrimmedString(220),
  pricingNote: optionalTrimmedString(300),
  bestFor: optionalTrimmedString(300),
  notFor: optionalTrimmedString(300),
  featureIds: idListSchema,
  useCaseIds: idListSchema
});

export const effortLevelSchema = z.enum(["LOW", "MEDIUM", "HIGH"]);
export const riskLevelSchema = z.enum(["LOW", "MEDIUM", "HIGH"]);

const stringListSchema = z.array(z.string().trim().min(1).max(120)).max(12);

export const adminBusinessFunctionSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: optionalTrimmedString(120),
  description: optionalTrimmedString(1000),
  status: statusSchema.default("PUBLISHED"),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0)
});

export const adminIndustrySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: optionalTrimmedString(120),
  description: optionalTrimmedString(1200),
  startingPoint: optionalTrimmedString(1200),
  cautions: optionalTrimmedString(1200),
  status: statusSchema.default("PUBLISHED"),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  metaTitle: optionalTrimmedString(120),
  metaDescription: optionalTrimmedString(220)
});

export const adminOpportunitySchema = z.object({
  name: z.string().trim().min(2).max(140),
  slug: optionalTrimmedString(140),
  description: optionalTrimmedString(1400),
  painPoint: optionalTrimmedString(1000),
  expectedBenefit: optionalTrimmedString(1000),
  startingPoint: optionalTrimmedString(1000),
  effortLevel: effortLevelSchema.default("MEDIUM"),
  riskLevel: riskLevelSchema.default("MEDIUM"),
  timeToValue: optionalTrimmedString(80),
  successMetrics: stringListSchema.default([]),
  status: statusSchema.default("PUBLISHED"),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  businessFunctionId: optionalTrimmedString(120),
  industryIds: idListSchema,
  useCaseIds: idListSchema,
  metaTitle: optionalTrimmedString(120),
  metaDescription: optionalTrimmedString(220)
});

export const adminUseCaseIntelligenceSchema = z.object({
  description: optionalTrimmedString(1000),
  outcome: optionalTrimmedString(1000),
  painPoints: stringListSchema.default([]),
  requiredInputs: stringListSchema.default([]),
  successMetrics: stringListSchema.default([]),
  implementationSteps: stringListSchema.default([]),
  effortLevel: effortLevelSchema.default("MEDIUM"),
  riskLevel: riskLevelSchema.default("MEDIUM"),
  timeToValue: optionalTrimmedString(80),
  businessFunctionId: optionalTrimmedString(120)
});
