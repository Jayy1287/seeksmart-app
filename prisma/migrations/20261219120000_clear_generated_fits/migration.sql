-- A fit score is now either an assessment or null. Nothing fills in a number.
ALTER TABLE "tool_use_cases" ALTER COLUMN "fit_score" DROP DEFAULT;
ALTER TABLE "tool_use_cases" ALTER COLUMN "fit_score" DROP NOT NULL;

-- The base seed wrote 86 or 74 and template text for every mapping of its 90
-- tools, always with this note. Keep the mappings, drop the invented values.
UPDATE "tool_use_cases"
SET "fit_score" = NULL,
    "recommendation_note" = NULL,
    "best_for" = NULL,
    "limitations" = NULL,
    "implementation_note" = NULL,
    "pricing_suitability" = NULL
WHERE "recommendation_note" LIKE '%based on current curated use-case data%';
