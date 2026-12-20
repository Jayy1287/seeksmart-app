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

type Case = [problem: string, accepted: string[]];

const cases: Case[] = [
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

// Written once all research was in and before the search was tuned, then never
// used to choose a word or a weight. A change that helps only `cases` is overfitted.
const unseenCases: Case[] = [
  ["my truck drivers waste fuel driving back and forth", ["route-optimisation", "vehicle-and-fleet-safety"]],
  ["our machines break down without warning", ["predictive-maintenance"]],
  ["guests ask the hotel the same things at midnight", ["guest-service"]],
  ["restaurant throws away too much food", ["restaurant-operations"]],
  ["I want to learn Spanish by talking", ["language-learning"]],
  ["marking sixty essays every weekend", ["marking-and-feedback"]],
  ["my daughter is struggling with maths", ["tutoring", "learning-support-needs"]],
  ["find grants for our charity", ["grants-and-fundraising"]],
  ["is this photo fake", ["fact-checking-and-verification"]],
  ["what plant is this", ["identify-nature-and-objects", "home-and-garden"]],
  ["podcast recording has background noise", ["audio-cleanup"]],
  ["turn a long podcast into short clips", ["clip-repurposing"]],
  ["music for my youtube video without copyright trouble", ["music-generation"]],
  ["retouch hundreds of wedding photos", ["photo-editing"]],
  ["design a logo", ["vector-and-logo-design"]],
  ["photos of my clothes on models without a photo shoot", ["product-photography"]],
  ["patients do not turn up to appointments", ["patient-access", "appointment-businesses"]],
  ["I sleep badly", ["sleep-and-chronic-conditions"]],
  ["feeling anxious and cannot get a therapist", ["mental-wellbeing"]],
  ["count calories from a picture of my plate", ["nutrition-tracking"]],
  ["someone is using stolen cards in my shop", ["returns-and-order-fraud", "fraud-detection"]],
  ["check if a supplier is on a sanctions list", ["identity-and-aml", "third-party-risk"]],
  ["employees click on scam emails", ["phishing-and-email-security"]],
  ["stock runs out or sits unsold", ["demand-forecasting"]],
  ["should I change my prices", ["dynamic-pricing", "revenue-management"]],
  ["will we have enough cash next month", ["cash-flow-forecasting"]],
  ["plan staff shifts for two cafes", ["workforce-scheduling"]],
  ["write a bid for a government tender", ["proposal-and-rfp-response"]],
  ["too many emails in my inbox", ["email-management"]],
  ["find a job abroad and fix my CV", ["job-search"]],
  ["inspect a roof without climbing", ["drone-inspection"]],
  ["how much is my house worth", ["property-valuation"]],
  ["show buyers an empty flat with furniture", ["property-marketing", "interior-and-space-visualisation"]],
  ["workers not wearing helmets on site", ["site-progress-and-safety"]],
  ["report our carbon emissions", ["carbon-accounting"]],
  ["electricity bill at the factory is too high", ["energy-optimisation"]],
  ["has someone already invented this", ["patent-and-trademark-search"]],
  ["new regulations keep catching us out", ["regulatory-monitoring"]],
  ["interview transcripts need sorting into themes", ["qualitative-analysis", "research-synthesis", "user-research"]],
  ["speak to customers in Arabic", ["arabic-language-ai"]],
  ["put subtitles and another language on our training video", ["video-localization", "voice-dubbing"]],
  ["claims for damaged cars take weeks", ["claims-processing"]],
  ["server went down and nobody knows why", ["incident-response"]],
  ["our old COBOL system needs replacing", ["legacy-modernisation"]],
  ["cracks in parts are missed on the production line", ["visual-inspection"]]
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

async function evalAudit(set: Case[]) {
  const dataset = await getAuditDataset();
  const covered = new Set(
    dataset.opportunities.flatMap(({ useCases }) => useCases.map(({ slug }) => slug))
  );
  let first = 0;
  let topThree = 0;
  let total = 0;

  console.log("\nAudit, with boxes ticked for something else");
  for (const [problem, accepted] of set) {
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

async function evalSearch(set: Case[]) {
  const catalogue = await getCatalogue();
  let first = 0;
  let topThree = 0;
  let total = 0;

  for (const [problem, accepted] of set) {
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
}

async function main() {
  for (const [name, set] of [["Known problems", cases], ["Unseen problems", unseenCases]] as const) {
    console.log(`\n== ${name}`);
    await evalSearch(set);
    await evalAudit(set);
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
