# SeekSmart System Design

How the system works today, from the product idea down to the scoring arithmetic.
Verified against the code and the live site on 2026-12-19.

`HANDOFF.md` is the longer operational handbook. Where the two disagree about
hosting, trust this file: the site runs on **Vercel**, while `HANDOFF.md`,
`README.md` and some code comments still describe the earlier Netlify setup.

## 1. What it is

Most AI directories answer "which tools exist?". SeekSmart answers an earlier
question: "which part of my business should use AI first, and with what?"

It has two halves that share one database:

- **The audit** asks 11 steps of questions and returns ranked opportunities, a
  readiness score, a tool shortlist and a two-week pilot plan.
- **The catalogue** (276 tools, plus use cases, opportunities and industries) is
  the evidence behind the audit, and brings in search traffic.

There is no LLM anywhere in the running product. Recommendations come from a
deterministic rules engine, so the same answers give the same result until the
rules or the catalogue change.

## 2. System at a glance

```mermaid
flowchart LR
  B[Browser] --> V[Vercel CDN]
  V -->|cached pages| B
  V --> N["Next.js 15 functions (Frankfurt)"]
  N -->|Prisma, port 6543 pooler| P[(Supabase Postgres)]
  B -->|logos, screenshots| S[Supabase Storage]
  N --> G[Google OAuth]
  N --> R[Resend email]
  N --> H[PostHog EU]
  B --> H
```

One Next.js app holds the UI, API, server logic and schema: a modular monolith.
At this size that is the right choice. There is one deployment, and no network
calls between internal services.

## 3. Code layers

```text
src/app/        routes, pages, API handlers
src/features/   UI by domain (audit, tools, admin, home, ...)
src/server/     queries, mutations, scoring, auth checks
src/shared/     types and vocabulary used by client and server
src/lib/        Prisma client, site config, media URLs, articles, playbooks
```

Dependencies point one way: `app -> features/server -> shared/lib`. UI
components never query the database.

## 4. Data model

```mermaid
erDiagram
  BusinessFunction ||--o{ Opportunity : groups
  BusinessFunction ||--o{ UseCase : groups
  Industry ||--o{ IndustryOpportunity : "priority"
  Opportunity ||--o{ IndustryOpportunity : ""
  Opportunity ||--o{ OpportunityUseCase : "priority"
  UseCase ||--o{ OpportunityUseCase : ""
  UseCase ||--o{ ToolUseCase : "fitScore"
  Tool ||--o{ ToolUseCase : ""
  Category ||--o{ Tool : contains
  Tool ||--o{ ToolAlternative : "compared with"
  User ||--o{ AuditRun : saves
  User ||--o{ ToolLike : likes
```

The path that matters is:

**Industry -> Opportunity -> UseCase -> Tool**

It is effectively a small hand-built knowledge graph. `ToolUseCase` is the most
valuable table: each row holds a 0-100 fit score plus what the tool is best for
and where it falls short *for that job*.

Articles, playbooks and industry guides are not in the database. They are
TypeScript files in `src/lib/`.

## 5. Life of an audit

```mermaid
sequenceDiagram
  participant W as Wizard (client)
  participant A as submitAuditAction
  participant D as Postgres
  participant S as scoreAudit
  W->>A: answers
  A->>A: Zod validation, session, rate limit
  A->>D: load the full taxonomy and tool fits
  A->>S: AuditInput + AuditDataset
  S-->>A: AuditResult
  A->>D: upsert AuditRun (user, rule version, input hash)
  A-->>W: redirect to /audit/r/[id]
```

Design choices worth knowing:

- **`scoreAudit(input, dataset)` is a pure function.** No database, clock or
  randomness, so it is easy to test and can be called from anywhere.
- **The wizard and engine use different vocabularies.** `toAuditInput` in
  `src/shared/recommendations/wizard.ts` maps plain questions onto engine
  fields, so either side can change alone.
- **Runs store both input and result.** Old result links keep working after the
  rules change. `ruleVersion` records which rules produced them.
- **Result links are shareable.** Anyone with the link to an unlocked run can
  read it.

## 6. How scoring works

Each opportunity gets four sub-scores, combined with fixed weights:

| Sub-score | Weight | Driven by |
|---|---|---|
| Impact | 0.42 | Industry match, function match, goals, pain points, systems, volume, urgency, payback time |
| Effort | 0.20 | Opportunity effort, technical comfort, process maturity, data readiness |
| Risk | 0.18 | Opportunity risk, data sensitivity, approval mode |
| Confidence | 0.20 | Amount of supporting evidence and matching input |

A higher effort or risk score means *easier* or *safer*. If the opportunity
belongs to a different business function, the total is capped at 84. Ties break
on industry priority, then confidence, impact and name. The top three are kept.

Tools are then ranked by their fit score for the opportunity's use cases, with
adjustments for budget, technical comfort and the systems already in use.

### Known weaknesses

1. **Keywords match inside other words.** Matching uses `text.includes(keyword)`.
   The keyword `bi` matches "dubbing" and "visibility"; `ap` matches "map" and
   "capture"; `app` matches "approval". Wrong matches raise the score and
   produce wrong "why this ranked" reasons.
2. **Meaning is invisible.** "Customers wait too long" shares no keyword with
   "slow response", so free text cannot be used as input.
3. **The weights are judgement, not measurement.** No labelled examples exist
   to show that one set of weights beats another.
4. **Fit scores are desk research.** Each one is a judgement from the vendor's
   public pages, not hands-on testing, and nothing rechecks them over time.

A fit score may be null, meaning the tool is listed for a job but not assessed.
The audit ranks only assessed fits and ignores the rest when it works out
confidence; pages and the MCP server show them as not assessed, after the scored
ones. Nothing supplies a default score. (Before `audit-rules-v3.1` the base seed
gave 90 tools a constant 86 or 74, so DeepL could be shortlisted for support.)

## 7. Search

The site search and `/api/v1/search` use a case-insensitive substring match.
The whole query must appear in one field. `chatbot` finds tools, while
`answer customer emails faster` returns nothing.

The MCP server does not use this. It has its own ranked search, described next.

### MCP server

`/api/mcp` lets AI assistants use the catalogue through seven read-only tools. Callers
sign in with OAuth (SeekSmart is its own authorization server) or send a personal key.
See [MCP.md](MCP.md) for setup and how sign-in works.

```text
POST /api/mcp -> origin and rate checks
              -> ssk_ key or ssa_ OAuth token, looked up by hash (401 names the sign-in server)
              -> createSeekSmartMcpServer
              -> getCatalogue (in-memory copy, refreshed every 10 minutes)
              -> searchIndex (BM25: rare words count more, word order ignored)
```

- **The calling assistant supplies the AI.** SeekSmart only returns data, so a
  call has no model cost.
- **Requests rarely touch Postgres.** One load per server instance serves
  everything for ten minutes. If a refresh fails, the old copy keeps serving.
- **Stateless.** Each request builds a fresh server, which suits serverless.
- **Sign-in costs one indexed lookup.** Keys and tokens are stored as SHA-256 hashes
  with no cache, so revoking takes effect at once.

```text
App -> 401 -> /.well-known/oauth-protected-resource/api/mcp -> /.well-known/oauth-authorization-server
    -> /oauth/authorize (checks app: metadata document or registration)
    -> /oauth/consent/<id> (signed in, Allow) -> app gets a one-time code
    -> /oauth/token (code + PKCE verifier) -> access token (1 h) + refresh token (rotated)
```
- **`notFor` and limitations are not searched.** They name jobs a tool is bad
  at, so matching them would recommend the wrong tool.

## 8. Rendering and caching

| Pages | Strategy |
|---|---|
| Home, listings, detail pages | Static with ISR: 1 hour, 6 hours, 24 hours |
| `/tools`, audit results, dashboard, admin | Rendered per request |
| `/api/v1/*` | Function per request |

The root layout does not read the session, which is what allows content pages
to be static. Login state and likes load in the browser afterwards.

`next.config.mjs` still sends `Netlify-CDN-Cache-Control`. Vercel ignores it, so
`/tools` and the public API currently run a function and database query on every
request.

## 9. Auth and trust boundaries

- **Users:** Auth.js v5, Google or email link, sessions stored in Postgres.
- **Admins:** an allow-listed Google email, or a password with an HMAC-signed
  cookie. Admin edits are logged in `admin_actions`.
- **Input:** Zod validation, body-size limits and same-origin checks.
- **Rate limits:** held in memory per function instance. They slow casual abuse
  but are not a reliable cap, so anything that costs money per call needs a
  limit stored in a shared place such as Postgres.

## 10. Catalogue pipeline

`catalogue/tools/*.json` (one file per tool, held to `catalogue/STANDARD.md`) ->
`scripts/catalogue.mjs check` (validate) -> `npm run db:seed:catalogue` -> Postgres.
Every step of the load is an upsert, so an interrupted run continues when run again.
`catalogue/rejected/` records what was turned down and why; the loader archives those
tools and their old links lead to the category. Separate scripts fetch logos, capture
screenshots and upload both to Supabase Storage.

Prices were checked in December 2026 and nothing refreshes them. The older files
(`prisma/data/tools-v2.json`, `base-tool-fits.json`, `seed-tools-v2.ts`) stay as a way
back until the new catalogue is live.

## 11. Quality checks

CI runs lint, typecheck, the scoring tests and the MCP server tests. `npm run test:smoke` checks
that the main routes respond. `npm run eval:search` scores
catalogue search on 24 fixed problems. There are no tests for site search, auth,
submissions or admin, and no measure of audit recommendation quality.

## 12. Working safely

A local `.env` may point at the production database. While it does, do not run
`npm run prisma:migrate` (it can offer to reset the database) or
`npm run db:seed` (it overwrites catalogue edits made in the admin workspace).
Use a local database for schema and seed work.
