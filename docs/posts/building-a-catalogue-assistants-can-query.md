# Building a tool catalogue that AI assistants can query

*December 2026. The code is open source: [github.com/Jayy1287/seeksmart-app](https://github.com/Jayy1287/seeksmart-app).*

Ask ChatGPT or Claude which AI tool to use for a job and you get a confident list. Some
of the tools changed their pricing last quarter, one shut down, and none of the answers
tell you the thing you actually need to know: is a specialised tool worth paying for, or
would the assistant you already have do the job?

[SeekSmart](https://www.seeksmart.in) is my answer to that. It is a catalogue of 1,045
AI tools, each one researched for the jobs it does, with a judgement on what it does
that a general assistant cannot. This post is about the part I found most interesting to
build: letting the assistants themselves query it, through an MCP server, so the answer
comes from checked data instead of the model's memory.

## Why a catalogue still matters when assistants exist

A model's knowledge of tools is frozen at training time and has no opinions it can
defend. The catalogue holds what the model cannot: the date each price was checked, who
each tool is *not* for, and a field I care about most, `edge`: what this tool does that
ChatGPT or Claude alone cannot. Tools that fail that test are not listed. 129 entries
were archived on the last rebuild for exactly that reason.

That makes SeekSmart a better data source than a better chatbot. So the obvious move is
to give it to the chatbots.

## The MCP server

The [Model Context Protocol](https://modelcontextprotocol.io) lets an assistant call
tools on a remote server. SeekSmart's server lives inside the same Next.js app as the
website, at `https://www.seeksmart.in/api/mcp`, and offers seven read-only tools:

| Tool | Job |
|---|---|
| `seeksmart_discover` | From a problem in plain words to the jobs AI can do, and the tools for them |
| `seeksmart_search_tools` | Search by name, industry, region, price or integration |
| `seeksmart_get_tool` | The full entry, including limits and who should skip it |
| `seeksmart_compare_tools` | Two to four tools side by side |
| `seeksmart_search_use_cases`, `seeksmart_get_use_case` | Browse and plan the jobs |
| `seeksmart_search_opportunities` | Where AI fits by industry or business function |

Three decisions shaped it.

**No model inside the server.** The assistant calling the server is already a very good
language model. The server's job is to return the right records, quickly, so a call
costs no AI tokens at all. `discover` is plain ranking: BM25-style keyword search over jobs and tools, rare
words weighted higher. The fields that say who a tool is *not* for are deliberately left
out of the search, because matching "not for large teams" to a query about large teams
would recommend exactly the wrong tool.

**Stateless and cached.** Each request builds a fresh server (Streamable HTTP, JSON
responses, no sessions), which suits serverless hosting. The published catalogue is
loaded into memory once per instance and refreshed every ten minutes, so most calls
never touch the database. If a refresh fails, the old copy keeps serving.

**Descriptions written for the model.** Tool descriptions say *when* to call the tool,
not just what it does. Every tool is marked read-only, with a title, which the Claude and
ChatGPT directories require.

## Measuring it

A catalogue that recommends the wrong thing confidently is worse than none, so search
quality is a number, not a feeling. `npm run eval:search` runs fixed problems through
the same `discover` function the server uses:

- 35 known problems: the right job first 27 times, in the top three 30 times.
- 45 problems written later and never tuned against: right first 38 times, top three 43.

The misses are instructive. "I sleep badly" and "workers not wearing helmets on site"
match nothing useful, because the catalogue has no good entry for them yet. The fix is
research, not a cleverer ranker.

## Sign-in: from keys to OAuth

The first version was public. The second needed a personal key: sign in, create a key
with an end date (six months at most), paste it into your app. Keys are stored only as a
SHA-256 hash and the last four characters, looked up on every request with no cache, so
revoking one works instantly. A database outage returns 503, not 401, so nobody throws
away a good key because of my bad afternoon.

Keys were quick to build, but they kept two doors shut. ChatGPT only connects to MCP
servers with OAuth or no auth at all, and the Claude and ChatGPT directories expect
OAuth. So SeekSmart is now its own OAuth 2.1 authorization server, following the MCP
authorization spec:

```text
App calls /api/mcp with no token
  -> 401, WWW-Authenticate names /.well-known/oauth-protected-resource/api/mcp
  -> that names the issuer, whose metadata is at /.well-known/oauth-authorization-server
  -> /oauth/authorize checks the app, then the consent page: "Let Claude Code use SeekSmart?"
  -> Allow returns a one-time code (with state and iss)
  -> /oauth/token swaps code + PKCE verifier for an access token (1 hour)
     and a refresh token (rotated on every use)
```

The part I didn't expect: how apps say who they are has changed. Dynamic client
registration, where every app registers itself, is now deprecated in the spec in favour
of **Client ID Metadata Documents**: the app's client id *is* a URL, and the document
there lists its name and return addresses. Claude Code's is
`https://claude.ai/oauth/claude-code-client-metadata`; ChatGPT's is
`https://chatgpt.com/oauth/client.json`. That makes the consent page more honest, because
it can say *Published by claude.ai* instead of trusting a name the app chose for itself.
It also means the server fetches URLs that strangers give it, so it only fetches public
https addresses, without redirects, under 32 KB, and caches them for a day.

ChatGPT goes one step further and proves its identity with `private_key_jwt`: it signs a
short-lived token with a key it publishes, and SeekSmart checks the signature, audience,
expiry and that the token is never reused.

A few details that cost me time:

- **One exact issuer.** The site's main address redirects from `seeksmart.in` to `www`.
  OAuth clients compare the issuer character for character, so everything is anchored to
  the address the request actually reached, and only known addresses are accepted.
- **Forms can't leave the site.** The content security policy only lets forms post to
  SeekSmart, and browsers apply that to the redirect after a form post too. The consent
  buttons call a server action that returns the address, and the page navigates there
  itself.
- **Refresh token reuse.** A refresh token used twice could mean a stolen token or a
  client retrying after a network error. A second use within a minute is just refused;
  later than that, it ends the whole connection.
- **Locking the database's side door.** Supabase exposes every table through a web API
  unless row-level security is on. The app never used that API, but nothing stopped
  someone with the project's public key from trying, so every table now has row-level
  security, and a test fails if a new table is added without it.

I tested sign-in with the official MCP client library against both registration routes,
using Claude Code's real metadata document, plus 32 failure cases: wrong PKCE verifier,
reused code, wrong return address, refusal, expiry, refresh reuse, disconnecting from
the dashboard.

## What it costs to run

The assistant brings the intelligence, the catalogue is cached in memory, and sign-in is
one indexed lookup per request. There is no model bill: the running cost is the web host
and a small Postgres database.

## Try it

Add `https://www.seeksmart.in/api/mcp` as a custom connector in Claude or ChatGPT,
sign in, and ask something like *"We keep running out of stock. What should I use?"*
Setup steps for each app are at [seeksmart.in/mcp](https://www.seeksmart.in/mcp).

The code, including the OAuth server, is AGPL-licensed on GitHub. If you are building
an MCP server and want to see a small, complete authorization server next to it, start
at `src/server/oauth`.
