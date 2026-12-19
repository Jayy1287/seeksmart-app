/**
 * Measures whether a problem phrased the way people say it leads to the right
 * job: first, and within the top three.
 *
 *   npm run eval:search
 *
 * Reads the catalogue from DATABASE_URL and writes nothing. Keep the expected
 * answers fixed when changing the search; add new cases instead of editing
 * ones that fail, and never copy these phrases into the catalogue's `asks`.
 */
import { prisma } from "@/lib/prisma";
import { discover } from "@/server/catalogue/discover";
import { getCatalogue } from "@/server/catalogue/snapshot";
import { getAuditDataset } from "@/server/recommendations/queries";
import { scoreAudit } from "@/server/recommendations/scoring";
import type { AuditInput } from "@/shared/recommendations/audit";

const cases: Array<[problem: string, accepted: string[]]> = [
  // Office and online business.
  ["answer customer emails faster", ["customer-support", "help-desk-automation", "ai-customer-service-agents"]],
  ["customers wait too long for a reply", ["customer-support", "help-desk-automation", "ai-customer-service-agents"]],
  ["too many support tickets", ["customer-support", "help-desk-automation", "ai-customer-service-agents"]],
  ["write product descriptions for my online store", ["copywriting", "writing-assistant", "seo-content", "product-content"]],
  ["get my website to rank on google", ["seo-content"]],
  ["post on instagram every day without spending hours", ["social-media-content"]],
  ["nobody writes down what was decided in meetings", ["meeting-summaries"]],
  ["typing supplier invoices into accounting by hand", ["accounts-payable-automation", "document-extraction"]],
  ["pull data out of PDFs", ["document-extraction", "diligence-document-analysis"]],
  ["follow up with new leads", ["sales-outreach", "sales-email-personalization", "lead-enrichment", "crm-update-automation"]],
  ["salespeople never update the CRM", ["crm-update-automation"]],
  ["screen job applicants", ["recruiting-support", "recruiting-automation", "talent-intelligence"]],
  ["check a contract before I sign it", ["contract-review"]],
  ["staff keep asking the same questions", ["internal-knowledge-search", "knowledge-management", "enterprise-knowledge-search"]],
  ["understand what customers say in reviews", ["customer-feedback-analysis"]],
  ["make sense of my sales spreadsheet", ["spreadsheet-automation", "data-analysis"]],
  ["monthly report for the board", ["executive-reporting", "bi-dashboard-analysis", "fp-a-reporting"]],
  ["translate my website into German", ["translation-and-localization"]],
  ["create ads images without a designer", ["image-creation", "design-assets"]],
  ["edit short videos for marketing", ["video-generation", "social-media-content", "video-editing"]],
  ["connect my apps so data moves automatically", ["workflow-automation"]],
  ["train new employees", ["training-content", "learning-and-enablement"]],
  ["see what competitors are doing", ["market-intelligence", "web-research"]],
  ["build a simple app without coding", ["app-prototyping", "internal-tool-generation"]],
  // Fields, sites, clinics and homes.
  ["my cows get sick and I notice too late", ["livestock-monitoring"]],
  ["my wheat has yellow patches", ["crop-monitoring"]],
  ["we miss phone calls while we are on a job", ["phone-answering"]],
  ["my mother is losing her sight and cannot read her letters", ["vision-assistance"]],
  ["I can't hear people on the phone", ["hearing-and-speech-assistance"]],
  ["insurance refused to pay for my treatment", ["consumer-rights-and-admin"]],
  ["doctors spend evenings typing notes", ["clinical-documentation"]],
  ["count the bricks and concrete from a drawing for a bid", ["construction-takeoff"]],
  ["chase customers who have not paid", ["accounts-receivable"]],
  ["finite element simulation takes days", ["engineering-simulation"]],
  ["translate court hearings into Hindi", ["indian-language-ai"]]
];

// The boxes say "a small online shop that wants better marketing", so only the
// typed problem can lead the audit to the right place.
const misleadingBoxes: AuditInput = {
  approvalMode: "owner-review",
  budgetRange: "moderate",
  businessFunctionSlug: "marketing",
  companySize: "small-team",
  dataReadiness: "accessible",
  dataSensitivity: "low",
  decisionOwner: "single-owner",
  goals: ["save-time"],
  industrySlug: "ecommerce",
  integrationNeeds: [],
  painPoints: ["manual-work"],
  technicalComfort: "low",
  urgency: "soon",
  workflowMaturity: "documented",
  workflowVolume: "weekly",
  pilotTimeline: "2 weeks"
};

async function evalAudit() {
  const dataset = await getAuditDataset();
  const covered = new Set(
    dataset.opportunities.flatMap(({ useCases }) => useCases.map(({ slug }) => slug))
  );
  let first = 0;
  let topThree = 0;
  let total = 0;

  console.log("\nAudit, with boxes ticked for something else");
  for (const [problem, accepted] of cases) {
    if (!accepted.some((slug) => covered.has(slug))) continue;
    total += 1;
    const top = scoreAudit({ ...misleadingBoxes, problem }, dataset).topOpportunities;
    const place = top.findIndex(({ useCases }) =>
      useCases.some(({ slug }) => accepted.includes(slug))
    );
    if (place === 0) first += 1;
    if (place >= 0) topThree += 1;
    else console.log(`miss  ${problem}\n      got ${top.map(({ slug }) => slug).join(", ")}`);
  }
  console.log(`audit first ${first}/${total}, top three ${topThree}/${total}`);
}

async function main() {
  const catalogue = await getCatalogue();
  let first = 0;
  let topThree = 0;
  let total = 0;

  for (const [problem, accepted] of cases) {
    if (!accepted.some((slug) => catalogue.useCasesBySlug.has(slug))) {
      console.log(`skip ${problem} (no accepted use case in this database)`);
      continue;
    }
    total += 1;
    const top = discover(catalogue, { problem, toolLimit: 1, useCaseLimit: 3 }).map(
      ({ useCase }) => useCase.slug
    );
    const position = top.findIndex((slug) => accepted.includes(slug));
    first += Number(position === 0);
    topThree += Number(position >= 0);
    console.log(`${position === 0 ? "1st " : position > 0 ? "top3" : "MISS"} ${problem} -> ${top.join(", ") || "(nothing)"}`);
  }

  console.log(`\nRight answer first: ${first}/${total}. In the top three: ${topThree}/${total}.`);
  await evalAudit();
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
