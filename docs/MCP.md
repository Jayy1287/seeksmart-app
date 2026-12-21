# SeekSmart MCP server

Use the SeekSmart catalogue from Claude, ChatGPT or any assistant that supports the
[Model Context Protocol](https://modelcontextprotocol.io). It is read-only and free, and
needs a SeekSmart account: apps sign in with OAuth, or you use a personal key.

```text
https://www.seeksmart.in/api/mcp
```

Use the `www` address. The bare domain redirects, and some clients do not follow
redirects.

## Connect

The same steps, with copy buttons, are at <https://www.seeksmart.in/mcp>.

**Claude (web and desktop):** open <https://claude.ai/customize/connectors>, choose Add,
then Add custom connector. Paste the URL, leave the advanced settings empty, add it, then
Connect. Sign in to SeekSmart and press Allow. On Team and Enterprise plans an owner adds
it and each person signs in.

**ChatGPT:** on chatgpt.com, open Settings, add your own app or MCP server, paste the URL
and choose OAuth. Which plans allow this changes often.

**Claude Code:**

```bash
claude mcp add --transport http --scope user seeksmart https://www.seeksmart.in/api/mcp
```

Then type `/mcp` in Claude Code, choose seeksmart and Authenticate.

**Clients with a JSON config that sign in themselves (VS Code and most others):**

```json
{
  "mcpServers": {
    "seeksmart": { "type": "http", "url": "https://www.seeksmart.in/api/mcp" }
  }
}
```

**Clients that only take a fixed header:** create a key at
<https://www.seeksmart.in/dashboard/keys> (up to six months; shown once) and add
`"headers": { "Authorization": "Bearer YOUR_KEY" }` to the entry above. For Claude Code:
`claude mcp add --transport http --scope user seeksmart https://www.seeksmart.in/api/mcp --header "Authorization: Bearer YOUR_KEY"`.

For local development, run `npm run dev` and use `http://localhost:3000/api/mcp`. Sign-in
works there too: the server describes itself with the address each request reached.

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
- Limits: 120 requests a minute per key or connected app, 300 per address, 64 KB per
  request and five active keys per account.

## How keys work

- A key is `ssk_` plus 256 random bits. The database holds only its SHA-256 hash and last
  four characters, so a leaked database does not leak keys.
- Every request looks the key up, with no cache: revoking or expiry takes effect at once.
- The six-month limit is checked in the form, on the server and by the database.
- A missing, wrong, expired or revoked key gets a 401 that says where to make a new one.
  A database outage gets a 503, so nobody replaces a good key.

## How OAuth sign-in works

SeekSmart is its own authorization server, following the MCP authorization spec
(revision 2026-07-28): OAuth 2.1 with PKCE, discovery through RFC 9728 and RFC 8414,
and `iss` in every reply (RFC 9207).

1. An app calls `/api/mcp` without a token and gets a 401 whose `WWW-Authenticate`
   names `/.well-known/oauth-protected-resource/api/mcp`. That document names the
   issuer, `https://www.seeksmart.in`, whose metadata is at
   `/.well-known/oauth-authorization-server`.
2. The app identifies itself one of two ways. Preferred: a Client ID Metadata Document,
   an https URL as its client id (Claude Code uses
   `https://claude.ai/oauth/claude-code-client-metadata`, ChatGPT
   `https://chatgpt.com/oauth/client.json`). SeekSmart fetches it once a day, only from
   public addresses, without redirects, at most 32 KB. Older apps register at
   `/oauth/register` (RFC 7591) instead.
3. `/oauth/authorize` checks the app and its return address, stores the request for ten
   minutes and sends the person to `/oauth/consent/<id>`, behind the normal sign-in. The
   page names the app, who published it and where it sends you back. A doubtful app gets
   an explanation page, never a redirect.
4. Allow sends the browser back with a one-time code. The app swaps it at `/oauth/token`
   with its PKCE verifier for an access token (`ssa_`, one hour) and a refresh token
   (`ssr_`, 30 days, replaced on every use). A refresh token used again after a minute
   ends the connection, because it must have been copied.
5. Apps prove who they are by the method they chose: none (PKCE only), a client secret,
   or `private_key_jwt` signed with keys they publish (ChatGPT).

Like keys, tokens and codes are stored only as SHA-256 hashes, looked up on every request
without a cache, and a database outage gives 503. A connection lasts at most six months
(the database enforces it), and the person can end it from the dashboard; `/oauth/revoke`
lets apps end it too. The token only reads the public catalogue: no account data is
reachable through it.

## Code

| File | Role |
|---|---|
| `src/app/api/mcp/route.ts` | HTTP endpoint: origin, rate, key and token checks |
| `src/server/oauth/flow.ts` | Authorization code flow, tokens, refresh and connections |
| `src/server/oauth/clients.ts` | Metadata documents, registration, client authentication |
| `src/server/oauth/endpoints.ts` | Discovery documents and the server's own addresses |
| `src/app/oauth/*`, `src/app/.well-known/*` | The OAuth endpoints and consent page |
| `src/server/mcp/keys.ts` | Finds and lists keys, records last use |
| `src/server/mcp/key-actions.ts` | Creates and revokes keys for the signed-in user |
| `src/shared/mcp-keys.ts` | Expiry rules shared by the form and the server |
| `src/server/mcp/server.ts` | Tool definitions and output shapes |
| `src/server/catalogue/snapshot.ts` | Loads and caches the published catalogue |
| `src/server/catalogue/discover.ts` | Matches a problem to jobs and tools; calls no model |
| `src/server/catalogue/search.ts` | Ranked keyword search |

`npm run test:mcp` drives every tool through a real MCP client against a fixture, and
checks the OAuth rules (PKCE, return addresses, signed client assertions, discovery).
`npm run eval:search` scores discovery on 35 fixed problems. On 2026-12-19, with 12 of
77 research areas done, the right job came first for 26 and in the top three for 29.
Most misses were in areas not yet researched.

## Listings

| Where | How | State |
|---|---|---|
| Official MCP Registry | `server.json` + `scripts/publish-mcp-registry.sh` (DNS TXT on `seeksmart.in` proves the `in.seeksmart` name) | Ready; needs the TXT record |
| Glama | Copies the official registry; claim at `glama.ai/mcp/connectors/in.seeksmart/catalogue` | After the registry |
| PulseMCP | Will copy the official registry when its submissions reopen | Paused by PulseMCP |
| Smithery | Curated only since October 2026; no submissions | Closed |
| Claude directory | Submit at `claude.ai/directory/manage` (paid plan): OAuth, tool titles and read-only hints are in place | To submit |
| ChatGPT apps | Submit at `platform.openai.com` after organisation verification; needs a demo video and a test account | To submit |
