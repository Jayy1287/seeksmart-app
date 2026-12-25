import assert from "node:assert/strict";
import { parsePaybackWeeks, scoreAudit, type AuditDataset, type AuditDatasetToolFit } from "./scoring";
import type { AuditInput } from "@/shared/recommendations/audit";
import { byFitScore, withoutGeneratedFit } from "@/shared/recommendations/fits";

const dataset: AuditDataset = {
  industries: [
    {
      id: "industry-ecommerce",
      name: "Ecommerce",
      slug: "ecommerce",
      cautions: "Review generated product and support claims before publishing."
    },
    {
      id: "industry-saas",
      name: "SaaS teams",
      slug: "saas-teams",
      cautions: null
    }
  ],
  businessFunctions: [
    {
      id: "function-support",
      name: "Customer Support",
      slug: "customer-support"
    },
    {
      id: "function-marketing",
      name: "Marketing",
      slug: "marketing"
    }
  ],
  opportunities: [
    {
      id: "opp-support",
      name: "Reduce support response time",
      slug: "reduce-support-response-time",
      description: "Answer repeated support questions faster.",
      painPoint: "Support teams lose time answering the same questions.",
      expectedBenefit: "Faster replies and fewer repeated manual answers.",
      startingPoint: "Group the last 50 support questions by topic.",
      effortLevel: "MEDIUM",
      riskLevel: "MEDIUM",
      timeToValue: "2-4 weeks",
      successMetrics: ["Response time", "Resolution rate"],
      businessFunction: {
        id: "function-support",
        name: "Customer Support",
        slug: "customer-support"
      },
      industries: [
        {
          id: "industry-ecommerce",
          name: "Ecommerce",
          slug: "ecommerce",
          priority: 0
        }
      ],
      useCases: [
        {
          id: "usecase-support",
          name: "Customer support",
          slug: "customer-support",
          outcome: "Faster, more consistent replies.",
          effortLevel: "MEDIUM",
          riskLevel: "MEDIUM",
          timeToValue: "2-4 weeks",
          asks: [],
          toolFits: [
            {
              fitScore: 84,
              recommendationNote: "Best mapped fit for support drafting.",
              bestFor: "Support reply drafting",
              limitations: null,
              pricingSuitability: "moderate",
              tool: {
                id: "tool-helpdesk",
                name: "Helpdesk AI",
                slug: "helpdesk-ai",
                logoUrl: "https://www.google.com/s2/favicons?domain=example.com&sz=128",
                pricingType: "FREEMIUM",
                hasFreePlan: true,
                audience: [],
                regions: [],
                industrySlugs: [],
                edgeWhy: null,
                assistantInstead: null,
                isVerified: true,
                category: {
                  name: "Customer Support"
                }
              }
            }
          ]
        }
      ]
    },
    {
      id: "opp-content",
      name: "Create SEO content briefs",
      slug: "create-seo-content-briefs",
      description: "Generate repeatable SEO briefs and article outlines.",
      painPoint: "Content planning takes too long.",
      expectedBenefit: "Faster briefs and more consistent article planning.",
      startingPoint: "Define one content template.",
      effortLevel: "LOW",
      riskLevel: "LOW",
      timeToValue: "1-2 weeks",
      successMetrics: ["Brief creation time"],
      businessFunction: {
        id: "function-marketing",
        name: "Marketing",
        slug: "marketing"
      },
      industries: [
        {
          id: "industry-saas",
          name: "SaaS teams",
          slug: "saas-teams",
          priority: 0
        }
      ],
      useCases: []
    }
  ]
};

const supportInput: AuditInput = {
  industrySlug: "ecommerce",
  businessFunctionSlug: "customer-support",
  companySize: "small-team",
  goals: ["save-time", "improve-quality"],
  painPoints: ["manual-work", "slow-response"],
  budgetRange: "low",
  technicalComfort: "moderate",
  dataSensitivity: "moderate",
  urgency: "soon",
  workflowMaturity: "documented",
  approvalMode: "owner-review",
  integrationNeeds: ["helpdesk"],
  workflowVolume: "daily",
  dataReadiness: "trusted",
  decisionOwner: "single-owner",
  pilotTimeline: "2 weeks",
  successMetric: "response time"
};

const supportResult = scoreAudit(supportInput, dataset);
assert.equal(
  supportResult.topOpportunities[0]?.slug,
  "reduce-support-response-time"
);
assert.equal(supportResult.topOpportunities[0]?.tools[0]?.slug, "helpdesk-ai");
assert.ok(
  supportResult.topOpportunities[0]?.reasons.some((reason) =>
    reason.includes("selected industry")
  )
);
assert.equal(supportResult.pilotPlan.successMetric, "response time");
assert.ok(supportResult.pilotPlan.baselineQuestion.includes("response time"));
assert.equal(supportResult.readiness.level, "Pilot-ready");
assert.ok(supportResult.summary.executiveBrief.includes("2 weeks"));
assert.ok(supportResult.summary.automationPosture.length > 0);

const sensitiveInput: AuditInput = {
  ...supportInput,
  dataSensitivity: "high"
};
const sensitiveResult = scoreAudit(sensitiveInput, dataset);
assert.ok(
  sensitiveResult.topOpportunities[0]?.cautions.some((caution) =>
    caution.includes("sensitive information")
  )
);
assert.ok(
  sensitiveResult.nextStepChecklist.some((item) =>
    item.includes("what data can and cannot be used")
  )
);

const discoveryInput: AuditInput = {
  ...supportInput,
  workflowMaturity: "undefined",
  dataReadiness: "scattered",
  decisionOwner: "cross-functional",
  successMetric: undefined,
  workflowVolume: "occasional"
};
const discoveryResult = scoreAudit(discoveryInput, dataset);
assert.equal(discoveryResult.readiness.level, "Discovery first");
assert.ok(
  discoveryResult.pilotPlan.target.includes("reliable baseline")
);

// A tool nobody has assessed must never be shortlisted or add confidence,
// however popular it is. DeepL once ranked for support on an invented 86.
const supportUseCase = dataset.opportunities[0].useCases[0];
const reviewedFit = supportUseCase.toolFits[0];

function withSupportFits(toolFits: AuditDatasetToolFit[]): AuditDataset {
  const [opportunity, ...rest] = dataset.opportunities;
  return {
    ...dataset,
    opportunities: [
      { ...opportunity, useCases: [{ ...supportUseCase, toolFits }] },
      ...rest
    ]
  };
}

const generatedFit = {
  ...reviewedFit,
  fitScore: 86,
  recommendationNote:
    "DeepL is mapped to customer support based on current curated use-case data.",
  bestFor: "Teams with a clear workflow and budget for a paid tool.",
  limitations:
    "Needs additional editorial verification before high-confidence adoption.",
  tool: {
    ...reviewedFit.tool,
    id: "tool-deepl",
    name: "DeepL",
    slug: "deepl",
    popularityScore: 99
  }
};
const unassessedFit = withoutGeneratedFit(generatedFit);
assert.equal(unassessedFit.fitScore, null);
assert.equal(unassessedFit.bestFor, null);
assert.equal(unassessedFit.limitations, null);
assert.equal(unassessedFit.pricingSuitability, null);
assert.equal(withoutGeneratedFit(reviewedFit), reviewedFit);

const mixed = scoreAudit(supportInput, withSupportFits([unassessedFit, reviewedFit]));
assert.deepEqual(mixed.topOpportunities, supportResult.topOpportunities);

const unassessedOnly = scoreAudit(supportInput, withSupportFits([unassessedFit]));
assert.deepEqual(unassessedOnly.topOpportunities[0]?.tools, []);
assert.deepEqual(
  unassessedOnly.topOpportunities,
  scoreAudit(supportInput, withSupportFits([])).topOpportunities
);

assert.deepEqual(
  [unassessedFit, { fitScore: 60 }, undefined, { fitScore: 90 }]
    .sort(byFitScore)
    .map((fit) => fit?.fitScore),
  [90, 60, null, undefined]
);

// What someone types outranks the boxes they tick.
const typedProblem = scoreAudit(
  { ...supportInput, problem: "Planning SEO content briefs takes too long" },
  dataset
);
assert.equal(supportResult.topOpportunities[0]?.slug, "reduce-support-response-time");
assert.equal(typedProblem.topOpportunities[0]?.slug, "create-seo-content-briefs");
assert.ok(
  typedProblem.topOpportunities[0]?.reasons.includes("Closely matches the problem you described.")
);
// A tool sold in one region ranks lower until the person says they are there.
const localFit = {
  ...reviewedFit,
  tool: { ...reviewedFit.tool, id: "tool-local", name: "Local desk", slug: "local-desk", regions: ["south-asia"] }
};
const shortlist = (region?: AuditInput["region"]) =>
  scoreAudit({ ...supportInput, region }, withSupportFits([localFit, reviewedFit]))
    .topOpportunities[0]?.tools.map(({ fitScore, slug }) => [slug, fitScore]);
assert.deepEqual(shortlist()?.[1]?.[0], "local-desk");
assert.ok((shortlist("south-asia")?.find(([slug]) => slug === "local-desk")?.[1] ?? 0) > (shortlist()?.[1]?.[1] ?? 100));
assert.ok(!shortlist("europe")?.some(([slug]) => slug === "local-desk"));
// Words that match nothing leave the ranking as it was.
assert.deepEqual(
  scoreAudit({ ...supportInput, problem: "zzz" }, dataset).topOpportunities,
  supportResult.topOpportunities
);

// Payback texts are read with their own units, as the upper bound in weeks.
for (const [text, weeks] of [
  ["2-4 weeks", 4],
  ["1-3 months", 13.05],
  ["1-3 days", 3 / 7],
  ["1 day to 4 weeks", 4],
  ["Same day to 1 week", 1],
  ["Same day", 0],
  ["Under a week", 1],
  ["One growing season", 13],
  ["Varies", null],
  [null, null]
] as const) {
  const parsed = parsePaybackWeeks(text);
  assert.equal(parsed === null ? null : Math.round(parsed * 100) / 100, weeks === null ? null : Math.round(weeks * 100) / 100, String(text));
}
// Months are slower than weeks, not faster.
assert.ok((parsePaybackWeeks("1-3 months") ?? 0) > (parsePaybackWeeks("4-8 weeks") ?? 0));

console.log("Recommendation scoring tests passed.");
