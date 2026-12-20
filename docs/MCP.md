# SeekSmart MCP server

Use the SeekSmart catalogue from Claude or any assistant that supports the
[Model Context Protocol](https://modelcontextprotocol.io). It is read-only and
needs no account or key.

```text
https://www.seeksmart.in/api/mcp
```

Use the `www` address. The bare domain redirects, and some clients do not follow
redirects.

## Connect

The same steps, with copy buttons, are at <https://www.seeksmart.in/mcp>.

**Claude (web and desktop):** open <https://claude.ai/customize/connectors>, choose Add,
then Add custom connector. Paste the URL, continue, pick No sign-in and add it.

**Claude Code:**

```bash
claude mcp add --transport http --scope user seeksmart https://www.seeksmart.in/api/mcp
```

**Clients with a JSON config:**

```json
{ "mcpServers": { "seeksmart": { "type": "http", "url": "https://www.seeksmart.in/api/mcp" } } }
```

For local development, run `npm run dev` and use `http://localhost:3000/api/mcp`.

## Try asking

- "My online store takes days to answer customer emails. What should I use, under $50 a month?"
- "Compare Tidio and Help Scout for customer support."
- "I run a small restaurant. Where should I start with AI?"
- "My cows get sick and I notice too late. I farm in Ireland."

## Tools

| Tool | What it does |
|---|---|
| `seeksmart_discover` | Start here: from a problem or an industry to the jobs AI can do, with tools that suit the region and size of business, and why a general assistant is not enough |
| `seeksmart_search_use_cases` | Finds or lists use cases |
| `seeksmart_get_use_case` | Steps, inputs, metrics and tools ranked by fit |
| `seeksmart_search_tools` | Finds tools by keyword, category, industry, region, price or integration |
| `seeksmart_get_tool` | Full entry, including who the tool is not for |
| `seeksmart_compare_tools` | Two to four tools side by side |
| `seeksmart_search_opportunities` | Where AI fits, by industry or business function |

## Good to know

- Fit scores are SeekSmart's editorial judgement, not user ratings. A `null`
  score means the tool is listed for that job but nobody has assessed it yet.
- Prices carry the date they were checked. Confirm them with the vendor.
- Entries marked `basic` have not had a full write-up.
- Catalogue text is CC BY-NC-SA 4.0: credit SeekSmart, non-commercial use only.
- Limits: 300 requests a minute per address and 64 KB per request.

## Code

| File | Role |
|---|---|
| `src/app/api/mcp/route.ts` | HTTP endpoint, origin and rate checks |
| `src/server/mcp/server.ts` | Tool definitions and output shapes |
| `src/server/catalogue/snapshot.ts` | Loads and caches the published catalogue |
| `src/server/catalogue/discover.ts` | Matches a problem to jobs and tools; calls no model |
| `src/server/catalogue/search.ts` | Ranked keyword search |

`npm run test:mcp` drives every tool through a real MCP client against a fixture.
`npm run eval:search` scores discovery on 35 fixed problems. On 2026-12-19, with 12 of
77 research areas done, the right job came first for 26 and in the top three for 29.
Most misses were in areas not yet researched.
