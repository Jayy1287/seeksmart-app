import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { buildCatalogue, type CatalogueTool } from "@/server/catalogue/catalogue";
import { MCP_TOOLS } from "@/shared/mcp";
import { createSeekSmartMcpServer } from "./server";

// Drives the server through a real MCP client and the HTTP handler, in process
// and against a fixture, so it needs no database and no network.

const support = { name: "Customer Support", slug: "customer-support" };
const ecommerce = { name: "Ecommerce", slug: "ecommerce" };
const farming = { name: "Farming", slug: "farming" };
const herd = { name: "Livestock monitoring", slug: "livestock" };
const finance = { name: "Finance", slug: "finance" };

function tool(overrides: Partial<CatalogueTool> & { name: string; slug: string }): CatalogueTool {
  return {
    shortDescription: "An AI product.",
    longDescription: null,
    websiteUrl: "https://example.com",
    vendor: null,
    category: support,
    pricingType: "PAID",
    startingPrice: null,
    hasFreePlan: false,
    pricingNote: null,
    bestFor: null,
    notFor: null,
    integrations: [],
    features: [],
    edgeTypes: [],
    edgeWhy: null,
    assistantInstead: null,
    audience: [],
    industries: [],
    regions: [],
    regionNote: null,
    evidence: null,
    sources: [],
    contentUpdatedAt: null,
    isResearched: true,
    useCaseFits: [],
    alternativeSlugs: [],
    ...overrides
  };
}

function fit(fitScore: number | null, useCase = support) {
  return { bestFor: null, fitScore, implementationNote: null, limitations: "Needs setup.", useCase };
}

function makeUseCase(name: string, slug: string, painPoint: string) {
  return {
    name,
    slug,
    description: null,
    outcome: null,
    painPoints: [painPoint],
    requiredInputs: [],
    successMetrics: [],
    implementationSteps: ["Collect examples."],
    asks: [] as string[],
    effortLevel: "LOW",
    riskLevel: "LOW",
    timeToValue: null,
    businessFunction: support
  };
}

const catalogue = buildCatalogue({
  businessFunctions: [support, finance],
  categories: [support, finance],
  industries: [ecommerce, farming],
  opportunities: [
    ["Second", "second", 1],
    ["First", "first", 0]
  ].map(([name, slug, priority]) => ({
    name: String(name),
    slug: String(slug),
    description: null,
    painPoint: null,
    expectedBenefit: null,
    startingPoint: null,
    effortLevel: "LOW",
    riskLevel: "LOW",
    timeToValue: null,
    successMetrics: [],
    businessFunction: support,
    industries: [{ name: "Ecommerce", slug: "ecommerce", priority: Number(priority) }],
    useCases: [support]
  })),
  tools: [
    tool({
      name: "Popular Desk",
      slug: "popular-desk",
      shortDescription: "Shared inbox that drafts replies to customer emails.",
      startingPrice: 50,
      useCaseFits: [fit(70)],
      alternativeSlugs: ["reply-bot", "unpublished-tool"]
    }),
    tool({
      name: "Reply Bot",
      slug: "reply-bot",
      hasFreePlan: true,
      pricingType: "FREEMIUM",
      integrations: ["Shopify"],
      useCaseFits: [fit(95)]
    }),
    // Listed for support but never assessed: must rank last and say so.
    tool({
      name: "Unrated",
      slug: "unrated",
      useCaseFits: [fit(null)]
    }),
    tool({
      name: "Ledger",
      slug: "ledger",
      category: finance,
      notFor: "Answering customer emails.",
      useCaseFits: [fit(80, finance)]
    }),
    tool({
      name: "Cow Collar",
      slug: "cow-collar",
      shortDescription: "Collar that spots sick cows.",
      edgeWhy: "It measures each animal all day.",
      assistantInstead: "Ask an assistant to explain a vet's report.",
      industries: [farming],
      regions: ["europe"],
      useCaseFits: [fit(90, herd)]
    }),
    tool({
      name: "Barn Camera",
      slug: "barn-camera",
      industries: [farming],
      regions: ["global"],
      useCaseFits: [fit(75, herd)]
    })
  ],
  useCases: [
    {
      ...makeUseCase("Livestock monitoring", "livestock", "Illness is seen late"),
      asks: ["My cows fall ill and nobody sees it in time"]
    },
    makeUseCase("Customer Support", "customer-support", "Customers wait too long"),
    makeUseCase("Invoice processing", "finance", "Invoices are typed by hand")
  ]
});

async function main() {
  const handler = createMcpHandler(() => createSeekSmartMcpServer(async () => catalogue), {
    maxSubscriptions: 0
  });
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://localhost/api/mcp"), {
      fetch: (url, init) => handler.fetch(new Request(url, init))
    })
  );

  async function call<T>(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args });
    const [block] = result.content;
    const text = block?.type === "text" ? block.text : "";
    if (!result.isError) {
      assert.deepEqual(JSON.parse(text), result.structuredContent);
    }
    return { data: result.structuredContent as T, isError: Boolean(result.isError), text };
  }
  type ToolPage = { next_offset: number | null; tools: Array<{ slug: string }>; total: number };
  const slugs = ({ data }: { data: ToolPage }) => data.tools.map(({ slug }) => slug);

  assert.equal(client.getServerCapabilities()?.tools?.listChanged, false);
  const { tools } = await client.listTools();
  // The public /mcp page must list exactly what the server offers.
  assert.deepEqual(tools.map(({ name }) => name).sort(), MCP_TOOLS.map(({ name }) => name).sort());
  for (const definition of tools) {
    assert.ok(definition.name.startsWith("seeksmart_"));
    assert.equal(definition.annotations?.readOnlyHint, true);
    assert.ok(definition.outputSchema);
  }

  // Words may be in any order and form; text saying what a tool is bad at is ignored.
  const emailHits = slugs(
    await call("seeksmart_search_tools", { query: "customer email replying" })
  );
  assert.equal(emailHits[0], "popular-desk");
  assert.ok(!emailHits.includes("ledger"));
  // A use case without a query ranks by fit, not popularity.
  assert.deepEqual(
    slugs(await call("seeksmart_search_tools", { use_case: "customer-support" })),
    ["reply-bot", "popular-desk", "unrated"]
  );
  assert.deepEqual(
    slugs(await call("seeksmart_search_tools", { max_starting_price_usd: 10 })),
    ["reply-bot"]
  );
  assert.deepEqual(slugs(await call("seeksmart_search_tools", { integration: "shopify" })), [
    "reply-bot"
  ]);

  const firstPage = await call<ToolPage>("seeksmart_search_tools", { limit: 2 });
  assert.equal(firstPage.data.total, 6);
  assert.equal(firstPage.data.next_offset, 2);
  const lastPage = await call<ToolPage>("seeksmart_search_tools", { limit: 2, offset: 4 });
  assert.deepEqual(slugs(lastPage), ["cow-collar", "barn-camera"]);
  assert.equal(lastPage.data.next_offset, null);

  const detail = await call<{ alternatives: Array<{ slug: string }> }>("seeksmart_get_tool", {
    tool: "Popular Desk"
  });
  assert.deepEqual(detail.data.alternatives, [{ name: "Reply Bot", slug: "reply-bot" }]);

  const comparison = await call<{ tools: Array<{ fit: { fit_score: number } | null }> }>(
    "seeksmart_compare_tools",
    { tools: ["reply-bot", "ledger"], use_case: "customer-support" }
  );
  assert.deepEqual(
    comparison.data.tools.map((entry) => entry.fit?.fit_score ?? null),
    [95, null]
  );

  const found = await call<{ use_cases: Array<{ slug: string }> }>("seeksmart_search_use_cases", {
    query: "customers waiting"
  });
  assert.equal(found.data.use_cases[0]?.slug, "customer-support");
  const opened = await call<{ tools: Array<{ fit_score: number | null; slug: string }> }>("seeksmart_get_use_case", {
    use_case: "customer-support"
  });
  assert.deepEqual(
    opened.data.tools.map(({ fit_score, slug }) => [slug, fit_score]),
    [["reply-bot", 95], ["popular-desk", 70], ["unrated", null]]
  );

  const opportunities = await call<{ opportunities: Array<{ slug: string }> }>(
    "seeksmart_search_opportunities",
    { industry: "ecommerce" }
  );
  assert.deepEqual(
    opportunities.data.opportunities.map(({ slug }) => slug),
    ["first", "second"]
  );

  // Discovery: from a problem or an industry to jobs, then tools offered there.
  type Discovery = {
    next_step: string;
    use_cases: Array<{
      slug: string;
      tools: Array<{ slug: string; built_for_this_industry: boolean; why_specialised: string | null }>;
    }>;
  };
  const discovered = async (args: Record<string, unknown>) =>
    (await call<Discovery>("seeksmart_discover", args)).data.use_cases.map((useCase) => [
      useCase.slug,
      ...useCase.tools.map((entry) => entry.slug)
    ]);
  assert.deepEqual(await discovered({ problem: "my cows are ill" }), [
    ["livestock", "cow-collar", "barn-camera"]
  ]);
  assert.deepEqual(await discovered({ problem: "my cows are ill", region: "south-asia" }), [
    ["livestock", "barn-camera"]
  ]);
  assert.deepEqual(await discovered({ industry: "farming" }), [
    ["livestock", "cow-collar", "barn-camera"]
  ]);
  // A tool built only for farms must not be offered to a shop.
  assert.deepEqual(await discovered({ problem: "my cows are ill", industry: "ecommerce" }), []);
  const nothing = await call<Discovery>("seeksmart_discover", { problem: "zzz qqq" });
  assert.ok(nothing.data.next_step.startsWith("Nothing matched"));
  const noInput = await call("seeksmart_discover", {});
  assert.ok(noInput.isError && noInput.text.includes("farming"));

  // Errors must tell the model what to do next.
  const badCategory = await call("seeksmart_search_tools", { category: "nope" });
  assert.ok(badCategory.isError && badCategory.text.includes("customer-support, finance"));
  const badTool = await call("seeksmart_get_tool", { tool: "reply-robot" });
  assert.ok(badTool.isError && badTool.text.includes("seeksmart_search_tools"));
  const sameTool = await call("seeksmart_compare_tools", { tools: ["ledger", "Ledger"] });
  assert.ok(sameTool.isError);
  const unknownArgument = await call("seeksmart_search_tools", { search: "crm" });
  assert.ok(unknownArgument.isError);

  await client.close();
  await handler.close();
  console.log("MCP server tests passed.");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
