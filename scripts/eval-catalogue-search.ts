/**
 * Measures how often use-case search finds a right answer in the top 3 for
 * problems phrased the way a business owner would say them.
 *
 *   npm run eval:search
 *
 * Reads the catalogue from DATABASE_URL and writes nothing. Keep the expected
 * answers fixed when changing the search; add new cases instead of editing
 * ones that fail.
 */
import { prisma } from "@/lib/prisma";
import { searchIndex } from "@/server/catalogue/search";
import { getCatalogue } from "@/server/catalogue/snapshot";

const cases: Array<[problem: string, accepted: string[]]> = [
  ["answer customer emails faster", ["customer-support", "help-desk-automation", "ai-customer-service-agents"]],
  ["customers wait too long for a reply", ["customer-support", "help-desk-automation", "ai-customer-service-agents"]],
  ["too many support tickets", ["customer-support", "help-desk-automation", "ai-customer-service-agents"]],
  ["write product descriptions for my online store", ["copywriting", "writing-assistant", "seo-content"]],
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
  ["edit short videos for marketing", ["video-generation", "social-media-content"]],
  ["connect my apps so data moves automatically", ["workflow-automation"]],
  ["train new employees", ["training-content", "learning-and-enablement"]],
  ["see what competitors are doing", ["market-intelligence", "web-research"]],
  ["build a simple app without coding", ["app-prototyping", "internal-tool-generation"]]
];

async function main() {
  const { useCaseIndex, useCases, useCasesBySlug } = await getCatalogue();
  let ranked = 0;
  let exactPhrase = 0;

  for (const [problem, accepted] of cases) {
    for (const slug of accepted) {
      if (!useCasesBySlug.has(slug)) {
        throw new Error(`Expected use case '${slug}' is not in the catalogue.`);
      }
    }
    const top = searchIndex(useCaseIndex, problem).slice(0, 3).map(({ item }) => item.slug);
    const hit = top.some((slug) => accepted.includes(slug));
    ranked += Number(hit);

    // The site search's rule: the whole query inside one field, first 5 by name.
    exactPhrase += Number(
      useCases
        .filter((useCase) =>
          [useCase.name, useCase.description, useCase.outcome].some((text) =>
            text?.toLowerCase().includes(problem.toLowerCase())
          )
        )
        .slice(0, 5)
        .some(({ slug }) => accepted.includes(slug))
    );
    console.log(`${hit ? "hit " : "MISS"} ${problem} -> ${top.join(", ") || "(nothing)"}`);
  }

  console.log(`\nRanked search, right answer in top 3: ${ranked}/${cases.length}`);
  console.log(`Exact-phrase site search, top 5:       ${exactPhrase}/${cases.length}`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
