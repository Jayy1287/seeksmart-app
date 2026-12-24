# Catalogue v3

About 1,000 specialised AI tools, each doing something a general assistant
cannot, mapped to use cases, industries and regions. The bar is in
[STANDARD.md](STANDARD.md), the map in `taxonomy.json`.

## Resume here
All state is in these files; nothing depends on a chat session.

```
node scripts/catalogue.mjs status      # what is done, how fresh, what is flagged
node scripts/catalogue.mjs next 8      # what to do next
node scripts/catalogue.mjs check       # is it all valid
node scripts/catalogue.mjs help        # every command
```

The catalogue is live, so most work now is keeping it fresh: a weekly recheck flags
listings that may have gone out of date and queues them for verification. That loop is
in [RECHECK.md](RECHECK.md). To suggest a new tool, start with
`node scripts/catalogue.mjs propose <https://address>`, which checks for duplicates and
earlier rejections.

To continue: take the next slices, give each to one researcher with the prompt
below, then run `check` and commit `catalogue/`. A `partial` slice resumes where
it stopped, because every decided tool already has its file.

> Work in the seeksmart-app repository. Read catalogue/STANDARD.md and follow it
> exactly for the slice `<slice>`. Start with
> `node scripts/catalogue.mjs brief <slice>`. Write only inside catalogue/tools,
> catalogue/rejected and catalogue/slices. Do not commit. Do not read .env. Save files
> after every two or three tools. Keep helper files in your own new scratch folder named
> after the slice; others are working at the same time. Load WebSearch; read pages with WebFetch or
> curl. Spawn no other agents. Final reply under 120 words: counts, hardest calls,
> gaps.

Run seven researchers at a time. Claude Code allows 200 web searches per turn, shared by
all of them, so add "Use at most 26 web searches" to each prompt and start the next
batch in a new turn. One slice costs roughly 300,000 tokens and 10 to 30 minutes.

## Plan
1. [x] Standard, taxonomy, checker
2. [x] Research every slice (`status` shows progress)
3. [x] Cross-slice review: duplicates, score calibration, thin use cases, dead links.
       Open points are in [REVIEW.md](REVIEW.md)
4. [x] Schema, migration and loader (`npm run db:seed:catalogue`). It archives rejected
       tools and the general assistants; old links to them lead to their category
5. [x] MCP discovery from a plain-language problem, by industry and region
       (`seeksmart_discover`). Run `npm run eval:search` again once research is finished
6. [x] Audit and site: industry, region and "why not just ChatGPT?" (`/discover`)
7. [x] Live since 2026-12-20. Logo upload is still open: [GO_LIVE.md](GO_LIVE.md), step 6
8. [x] Keeping it fresh: weekly recheck, verification queue, optional agent, publish diff
       ([RECHECK.md](RECHECK.md)). `PUBLISHED.json` records the commit that is live

## Decisions
- Unit of work is a slice: one job area, industry or region, 13 to 16 tools at most.
- General assistants (`baselines`) are the yardstick, not listings.
- Quality beats the number: a slice may finish below its target.
- `prisma/data/tools-v2.json` and `base-tool-fits.json` stay the live source until
  step 4 replaces them.
- For a local build set `DATABASE_URL`, `DIRECT_URL` and `BUILD_DATABASE_URL`; `next build`
  prefers the last one, so a production value there would prerender live data.
