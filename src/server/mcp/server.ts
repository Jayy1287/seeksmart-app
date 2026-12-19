import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { absoluteUrl } from "@/lib/site";
import type {
  Catalogue,
  CatalogueOpportunity,
  CatalogueTool,
  CatalogueUseCase,
  NamedRef
} from "@/server/catalogue/catalogue";
import { searchIndex, type SearchIndex } from "@/server/catalogue/search";

const instructions = `SeekSmart is a curated catalogue of AI tools for small businesses, organised by the job to be done.

Suggested path: turn the user's problem into a use case (seeksmart_search_use_cases, or seeksmart_search_opportunities when they do not know where AI fits), open it with seeksmart_get_use_case for tools ranked by fit, then compare two to four finalists with seeksmart_compare_tools.

- Search is keyword-based. Use a few concrete words ("support email replies"), and try other wording if results look weak. matched_terms shows which words hit.
- Fit scores (0-100) are SeekSmart's editorial judgement for one use case, not user ratings or benchmarks. fit_score null means the tool is listed for that job but has not been assessed.
- Prices are in USD and were checked on pricing_checked_on. Tell the user to confirm on the vendor's site.
- Tell the user about not_for and limitations, not only the strengths.
- Link seeksmart_url when you cite an entry. Catalogue text is CC BY-NC-SA 4.0: credit SeekSmart.`;

const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false
} as const;

const refSchema = z.object({ name: z.string(), slug: z.string() });

const toolSummarySchema = z.object({
  name: z.string(),
  slug: z.string(),
  category: z.string(),
  summary: z.string(),
  best_for: z.string().nullable(),
  pricing: z.enum(["FREE", "PAID", "FREEMIUM"]),
  starting_price_usd: z.number().nullable(),
  has_free_plan: z.boolean(),
  seeksmart_url: z.string()
});

const fitScoreSchema = z
  .number()
  .nullable()
  .describe("0-100 editorial fit for this use case; null if not assessed");

const toolFitSchema = z.object({
  use_case: refSchema,
  fit_score: fitScoreSchema,
  best_for: z.string().nullable(),
  limitations: z.string().nullable(),
  first_step: z.string().nullable()
});

const toolDetailSchema = toolSummarySchema.extend({
  website_url: z.string(),
  vendor: z.string().nullable(),
  description: z.string().nullable(),
  not_for: z.string().nullable(),
  pricing_note: z.string().nullable(),
  pricing_checked_on: z.string().nullable(),
  integrations: z.array(z.string()),
  features: z.array(z.string()),
  use_case_fits: z.array(toolFitSchema),
  alternatives: z.array(refSchema),
  detail_level: z
    .enum(["researched", "basic"])
    .describe("'basic' entries have not had a full write-up; rely on them less")
});

const useCaseSummarySchema = z.object({
  name: z.string(),
  slug: z.string(),
  business_function: z.string().nullable(),
  outcome: z.string().nullable(),
  effort: z.string(),
  risk: z.string(),
  time_to_value: z.string().nullable(),
  tool_count: z.number(),
  seeksmart_url: z.string()
});

const opportunitySchema = z.object({
  name: z.string(),
  slug: z.string(),
  business_function: z.string().nullable(),
  pain_point: z.string().nullable(),
  expected_benefit: z.string().nullable(),
  starting_point: z.string().nullable(),
  effort: z.string(),
  risk: z.string(),
  time_to_value: z.string().nullable(),
  success_metrics: z.array(z.string()),
  use_cases: z.array(refSchema),
  seeksmart_url: z.string()
});

const pageShape = {
  total: z.number(),
  next_offset: z.number().nullable().describe("Pass as offset for the next page; null on the last page")
};
const matchedTerms = {
  matched_terms: z.array(z.string()).describe("Query words found in this entry")
};

const querySchema = z
  .string()
  .trim()
  .max(200)
  .optional()
  .describe("A few concrete words, e.g. 'invoice data entry'. Omit to browse by filters");
const slugSchema = z.string().trim().toLowerCase().min(1).max(120);
const limitSchema = (fallback: number) =>
  z.number().int().min(1).max(25).default(fallback).describe("Results per page");
const offsetSchema = z.number().int().min(0).max(1000).default(0).describe("Results to skip");

/**
 * Builds one server per HTTP request, as the SDK requires. The catalogue is
 * passed in so tests can run against a fixture without a database.
 */
export function createSeekSmartMcpServer(getCatalogue: () => Promise<Catalogue>) {
  const server = new McpServer(
    {
      name: "seeksmart-mcp-server",
      title: "SeekSmart AI tool catalogue",
      version: "1.0.0",
      websiteUrl: absoluteUrl("/")
    },
    // Tools never change at runtime, so clients need not subscribe to changes.
    { capabilities: { tools: { listChanged: false } }, instructions }
  );

  server.registerTool(
    "seeksmart_search_tools",
    {
      title: "Search AI tools",
      description: `Search SeekSmart's AI tools by keyword and filters, best match first. With use_case and no query, results are ordered by fit for that use case.

Use when the user names a tool type, budget, or integration ("free tools that work with Shopify"). If they describe a business problem, start with seeksmart_search_use_cases: its results are ranked by fit for the job. Returns short entries; call seeksmart_get_tool for pricing notes and limitations.`,
      inputSchema: z.strictObject({
        query: querySchema,
        category: slugSchema.optional().describe("Category slug, e.g. 'customer-support', 'finance'"),
        use_case: slugSchema.optional().describe("Use-case slug from seeksmart_search_use_cases"),
        integration: z
          .string()
          .trim()
          .min(2)
          .max(60)
          .optional()
          .describe("Product it must integrate with, e.g. 'Shopify'. Only researched entries list integrations"),
        pricing: z.enum(["FREE", "PAID", "FREEMIUM"]).optional(),
        free_plan_only: z.boolean().default(false).describe("Only tools that are free or have a free plan"),
        max_starting_price_usd: z
          .number()
          .min(0)
          .optional()
          .describe("Highest acceptable entry price. Tools with no recorded price and no free plan are left out"),
        limit: limitSchema(8),
        offset: offsetSchema
      }),
      outputSchema: z.object({
        ...pageShape,
        tools: z.array(toolSummarySchema.extend(matchedTerms))
      }),
      annotations: readOnly
    },
    async (input) => {
      const catalogue = await getCatalogue();
      assertKnown(catalogue.categories, input.category, "category");
      assertKnown(catalogue.useCases, input.use_case, "use_case");
      const integration = input.integration?.toLowerCase();
      const maxPrice = input.max_starting_price_usd;
      const fitFor = (tool: CatalogueTool) =>
        tool.useCaseFits.find((fit) => fit.useCase.slug === input.use_case);

      const hits = runSearch(catalogue.toolIndex, input.query).filter(
        ({ item: tool }) =>
          (!input.category || tool.category.slug === input.category) &&
          (!input.use_case || fitFor(tool)) &&
          (!integration ||
            tool.integrations.some((name) => name.toLowerCase().includes(integration))) &&
          (!input.pricing || tool.pricingType === input.pricing) &&
          (!input.free_plan_only || isFreeToStart(tool)) &&
          (maxPrice === undefined ||
            isFreeToStart(tool) ||
            (tool.startingPrice !== null && tool.startingPrice <= maxPrice))
      );
      if (input.use_case && !input.query) {
        hits.sort((a, b) => byFit(fitFor(a.item), fitFor(b.item)));
      }

      const page = paginate(hits, input);
      return jsonResult({
        total: page.total,
        next_offset: page.nextOffset,
        tools: page.items.map(({ item, matchedTerms }) => ({
          ...toToolSummary(item),
          matched_terms: matchedTerms
        }))
      });
    }
  );

  server.registerTool(
    "seeksmart_get_tool",
    {
      title: "Get an AI tool",
      description:
        "Full entry for one tool: what it does, who it is and is not for, pricing note with check date, integrations, fit score and limitations per use case, and alternatives.",
      inputSchema: z.strictObject({
        tool: slugSchema.describe("Tool slug, e.g. 'chatgpt'. An exact tool name also works")
      }),
      outputSchema: toolDetailSchema,
      annotations: readOnly
    },
    async ({ tool }) => {
      const catalogue = await getCatalogue();
      return jsonResult(toToolDetail(findTool(catalogue, tool), catalogue));
    }
  );

  server.registerTool(
    "seeksmart_compare_tools",
    {
      title: "Compare AI tools",
      description:
        "Compare two to four tools side by side. Pass use_case to judge them on one job; fit: null means the tool is not listed for that job, and fit_score: null means it has not been assessed; neither means a bad fit. Without it, shared_use_cases lists the jobs all of them cover.",
      inputSchema: z.strictObject({
        tools: z.array(slugSchema).min(2).max(4).describe("Tool slugs, e.g. ['tidio', 'help-scout']"),
        use_case: slugSchema.optional().describe("Use-case slug to compare on")
      }),
      outputSchema: z.object({
        use_case: refSchema.nullable(),
        shared_use_cases: z.array(refSchema),
        tools: z.array(
          toolDetailSchema
            .omit({ description: true, use_case_fits: true, alternatives: true })
            .extend({ fit: toolFitSchema.nullable() })
        )
      }),
      annotations: readOnly
    },
    async (input) => {
      const catalogue = await getCatalogue();
      assertKnown(catalogue.useCases, input.use_case, "use_case");
      const tools = [...new Set(input.tools.map((slug) => findTool(catalogue, slug)))];
      if (tools.length < 2) {
        throw new Error("Those all refer to the same tool. Pass at least two different tools.");
      }
      const useCase = input.use_case ? catalogue.useCasesBySlug.get(input.use_case) : undefined;

      return jsonResult({
        use_case: useCase ? toRef(useCase) : null,
        shared_use_cases: tools[0].useCaseFits
          .map((fit) => toRef(fit.useCase))
          .filter(({ slug }) =>
            tools.every((tool) => tool.useCaseFits.some((fit) => fit.useCase.slug === slug))
          ),
        tools: tools.map((tool) => {
          const { description, use_case_fits, alternatives, ...rest } = toToolDetail(tool, catalogue);
          void description;
          void alternatives;
          return {
            ...rest,
            fit: use_case_fits.find((fit) => fit.use_case.slug === useCase?.slug) ?? null
          };
        })
      });
    }
  );

  server.registerTool(
    "seeksmart_search_use_cases",
    {
      title: "Search AI use cases",
      description:
        "Find the use case (job to be done) that matches a business problem, e.g. 'customers wait too long for replies'. Start here when the user describes a problem, then pass the slug to seeksmart_get_use_case. Omit query to list them all.",
      inputSchema: z.strictObject({
        query: querySchema,
        business_function: slugSchema
          .optional()
          .describe("Business-function slug, e.g. 'marketing', 'customer-support'"),
        limit: limitSchema(8),
        offset: offsetSchema
      }),
      outputSchema: z.object({
        ...pageShape,
        use_cases: z.array(useCaseSummarySchema.extend(matchedTerms))
      }),
      annotations: readOnly
    },
    async (input) => {
      const catalogue = await getCatalogue();
      assertKnown(catalogue.businessFunctions, input.business_function, "business_function");
      const page = paginate(
        runSearch(catalogue.useCaseIndex, input.query).filter(
          ({ item }) =>
            !input.business_function || item.businessFunction?.slug === input.business_function
        ),
        input
      );
      return jsonResult({
        total: page.total,
        next_offset: page.nextOffset,
        use_cases: page.items.map(({ item, matchedTerms }) => ({
          ...toUseCaseSummary(item, catalogue),
          matched_terms: matchedTerms
        }))
      });
    }
  );

  server.registerTool(
    "seeksmart_get_use_case",
    {
      title: "Get an AI use case",
      description:
        "Everything needed to act on one use case: pain points, inputs to prepare, implementation steps, success metrics, and the best tools for it, ranked by fit score with limitations.",
      inputSchema: z.strictObject({
        use_case: slugSchema.describe("Use-case slug from seeksmart_search_use_cases"),
        tool_limit: z.number().int().min(1).max(20).default(8).describe("How many ranked tools to return")
      }),
      outputSchema: useCaseSummarySchema.extend({
        description: z.string().nullable(),
        pain_points: z.array(z.string()),
        inputs_to_prepare: z.array(z.string()),
        implementation_steps: z.array(z.string()),
        success_metrics: z.array(z.string()),
        tools: z.array(
          toolSummarySchema.extend({
            fit_score: fitScoreSchema,
            fit_best_for: z.string().nullable(),
            limitations: z.string().nullable()
          })
        )
      }),
      annotations: readOnly
    },
    async (input) => {
      const catalogue = await getCatalogue();
      const useCase = catalogue.useCasesBySlug.get(input.use_case);
      if (!useCase) {
        throw unknownSlug("use_case", input.use_case, catalogue.useCases);
      }
      return jsonResult({
        ...toUseCaseSummary(useCase, catalogue),
        description: useCase.description,
        pain_points: useCase.painPoints,
        inputs_to_prepare: useCase.requiredInputs,
        implementation_steps: useCase.implementationSteps,
        success_metrics: useCase.successMetrics,
        tools: rankToolsForUseCase(catalogue, useCase.slug)
          .slice(0, input.tool_limit)
          .map(({ fit, tool }) => ({
            ...toToolSummary(tool),
            fit_score: fit.fitScore,
            fit_best_for: fit.bestFor,
            limitations: fit.limitations
          }))
      });
    }
  );

  server.registerTool(
    "seeksmart_search_opportunities",
    {
      title: "Find where AI fits a business",
      description:
        "Find business opportunities for AI by industry, business function, or keywords. Use when the user asks where to start with AI rather than for a specific tool. With an industry and no query, results follow SeekSmart's priority order for that industry. Each result links to use cases that list tools.",
      inputSchema: z.strictObject({
        query: querySchema,
        industry: slugSchema
          .optional()
          .describe("Industry slug, e.g. 'ecommerce', 'retail-and-hospitality', 'local-services'"),
        business_function: slugSchema.optional().describe("Business-function slug, e.g. 'operations'"),
        limit: limitSchema(5),
        offset: offsetSchema
      }),
      outputSchema: z.object({
        ...pageShape,
        opportunities: z.array(opportunitySchema.extend(matchedTerms))
      }),
      annotations: readOnly
    },
    async (input) => {
      const catalogue = await getCatalogue();
      assertKnown(catalogue.industries, input.industry, "industry");
      assertKnown(catalogue.businessFunctions, input.business_function, "business_function");
      const priorityIn = (opportunity: CatalogueOpportunity) =>
        opportunity.industries.find(({ slug }) => slug === input.industry)?.priority;

      const hits = runSearch(catalogue.opportunityIndex, input.query).filter(
        ({ item }) =>
          (!input.industry || priorityIn(item) !== undefined) &&
          (!input.business_function || item.businessFunction?.slug === input.business_function)
      );
      if (input.industry && !input.query) {
        hits.sort((a, b) => (priorityIn(a.item) ?? 0) - (priorityIn(b.item) ?? 0));
      }

      const page = paginate(hits, input);
      return jsonResult({
        total: page.total,
        next_offset: page.nextOffset,
        opportunities: page.items.map(({ item, matchedTerms }) => ({
          ...toOpportunity(item),
          matched_terms: matchedTerms
        }))
      });
    }
  );

  return server;
}

function runSearch<T>(index: SearchIndex<T>, query: string | undefined) {
  return query
    ? searchIndex(index, query)
    : index.items.map((item) => ({ item, matchedTerms: [] as string[] }));
}

function paginate<T>(items: T[], { limit, offset }: { limit: number; offset: number }) {
  const end = offset + limit;
  return {
    items: items.slice(offset, end),
    nextOffset: end < items.length ? end : null,
    total: items.length
  };
}

function rankToolsForUseCase(catalogue: Catalogue, slug: string) {
  return catalogue.tools
    .flatMap((tool) =>
      tool.useCaseFits.filter((fit) => fit.useCase.slug === slug).map((fit) => ({ fit, tool }))
    )
    .sort((a, b) => byFit(a.fit, b.fit));
}

type Fit = CatalogueTool["useCaseFits"][number];

/** Highest score first; tools nobody has assessed go last. */
function byFit(a: Fit | undefined, b: Fit | undefined) {
  return (b?.fitScore ?? -1) - (a?.fitScore ?? -1);
}

function isFreeToStart(tool: CatalogueTool) {
  return tool.hasFreePlan || tool.pricingType === "FREE";
}

function findTool(catalogue: Catalogue, value: string) {
  const tool =
    catalogue.toolsBySlug.get(value) ??
    catalogue.tools.find(({ name }) => name.toLowerCase() === value);
  if (tool) {
    return tool;
  }
  const similar = searchIndex(catalogue.toolIndex, value.replaceAll("-", " "))
    .slice(0, 5)
    .map(({ item }) => item.slug);
  throw new Error(
    `No tool '${value}' in the catalogue.${
      similar.length > 0 ? ` Possibly related: ${similar.join(", ")}.` : ""
    } Use seeksmart_search_tools to find the right slug.`
  );
}

function assertKnown(options: NamedRef[], value: string | undefined, field: string) {
  if (value && !options.some(({ slug }) => slug === value)) {
    throw unknownSlug(field, value, options);
  }
}

// Thrown messages reach the model as the tool result, so list what would work.
function unknownSlug(field: string, value: string, options: NamedRef[]) {
  return new Error(
    `Unknown ${field} '${value}'. Use one of: ${options.map(({ slug }) => slug).join(", ")}.`
  );
}

function toRef({ name, slug }: NamedRef) {
  return { name, slug };
}

function toToolSummary(tool: CatalogueTool): z.infer<typeof toolSummarySchema> {
  return {
    name: tool.name,
    slug: tool.slug,
    category: tool.category.name,
    summary: tool.shortDescription,
    best_for: tool.bestFor,
    pricing: tool.pricingType,
    starting_price_usd: tool.startingPrice,
    has_free_plan: tool.hasFreePlan,
    seeksmart_url: absoluteUrl(`/tools/${tool.slug}`)
  };
}

function toToolDetail(
  tool: CatalogueTool,
  catalogue: Catalogue
): z.infer<typeof toolDetailSchema> {
  return {
    ...toToolSummary(tool),
    website_url: tool.websiteUrl,
    vendor: tool.vendor,
    description: tool.longDescription,
    not_for: tool.notFor,
    pricing_note: tool.pricingNote,
    pricing_checked_on: tool.contentUpdatedAt,
    integrations: tool.integrations,
    features: tool.features,
    use_case_fits: tool.useCaseFits.map((fit) => ({
      use_case: toRef(fit.useCase),
      fit_score: fit.fitScore,
      best_for: fit.bestFor,
      limitations: fit.limitations,
      first_step: fit.implementationNote
    })),
    // Looking slugs up in the snapshot drops alternatives that are unpublished.
    alternatives: tool.alternativeSlugs.flatMap((slug) => {
      const alternative = catalogue.toolsBySlug.get(slug);
      return alternative ? [toRef(alternative)] : [];
    }),
    detail_level: tool.isResearched ? "researched" : "basic"
  };
}

function toUseCaseSummary(
  useCase: CatalogueUseCase,
  catalogue: Catalogue
): z.infer<typeof useCaseSummarySchema> {
  return {
    name: useCase.name,
    slug: useCase.slug,
    business_function: useCase.businessFunction?.name ?? null,
    outcome: useCase.outcome,
    effort: useCase.effortLevel,
    risk: useCase.riskLevel,
    time_to_value: useCase.timeToValue,
    tool_count: rankToolsForUseCase(catalogue, useCase.slug).length,
    seeksmart_url: absoluteUrl(`/use-cases/${useCase.slug}`)
  };
}

function toOpportunity(opportunity: CatalogueOpportunity): z.infer<typeof opportunitySchema> {
  return {
    name: opportunity.name,
    slug: opportunity.slug,
    business_function: opportunity.businessFunction?.name ?? null,
    pain_point: opportunity.painPoint,
    expected_benefit: opportunity.expectedBenefit,
    starting_point: opportunity.startingPoint,
    effort: opportunity.effortLevel,
    risk: opportunity.riskLevel,
    time_to_value: opportunity.timeToValue,
    success_metrics: opportunity.successMetrics,
    use_cases: opportunity.useCases.map(toRef),
    seeksmart_url: absoluteUrl(`/opportunities/${opportunity.slug}`)
  };
}

function jsonResult<T extends Record<string, unknown>>(data: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
    structuredContent: data
  };
}
