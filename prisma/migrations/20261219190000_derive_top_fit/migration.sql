-- popularity_score held hand-typed numbers with no source. It now holds the
-- tool's best assessed fit (0 if none), kept as a column so lists can sort by it.
UPDATE "tools"
SET "popularity_score" = COALESCE(
  (SELECT MAX("fit_score") FROM "tool_use_cases" WHERE "tool_use_cases"."tool_id" = "tools"."id"),
  0
);
