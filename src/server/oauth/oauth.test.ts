import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import {
  generateToken,
  hashToken,
  isAllowedRedirectUri,
  isPkceChallenge,
  readBearerAccessToken,
  redirectLabel,
  redirectUriMatches,
  sameResource,
  verifyPkce,
  withParams
} from "./format";
import { authorizationServerMetadata, oauthOrigin, protectedResourceMetadata } from "./endpoints";
import { isMetadataDocumentClientId, verifyClientAssertion } from "./clients";
import { assertPublicHttpsUrl } from "./safe-fetch";

// Tokens look the way the MCP route expects and never collide.
const access = generateToken("access");
assert.match(access, /^ssa_[A-Za-z0-9_-]{43}$/);
assert.equal(readBearerAccessToken(`Bearer ${access}`), access);
for (const bad of [null, "", access, `Bearer ${generateToken("refresh")}`, `Bearer ${access}x`, "Bearer ssk_x"]) {
  assert.equal(readBearerAccessToken(bad), null, String(bad));
}
assert.notEqual(hashToken(access), hashToken(generateToken("access")));

// PKCE S256, with the example from RFC 7636, appendix B.
const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
assert.equal(createHash("sha256").update(verifier).digest("base64url"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
assert.ok(verifyPkce(verifier, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"));
assert.ok(!verifyPkce(verifier.slice(0, -1) + "Y", "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"));
assert.ok(!verifyPkce("short", "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"));
assert.ok(isPkceChallenge("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"));
assert.ok(!isPkceChallenge("plain-text"));

// Return addresses: the ones Claude, Claude Code, ChatGPT and VS Code use pass.
for (const good of [
  "https://claude.ai/api/mcp/auth_callback",
  "https://chatgpt.com/connector_platform_oauth_redirect",
  "http://localhost/callback",
  "http://127.0.0.1:33418/",
  "https://vscode.dev/redirect",
  "cursor://anysphere.cursor-retrieval/oauth/user-seeksmart/callback"
]) {
  assert.ok(isAllowedRedirectUri(good), good);
}
for (const bad of [
  "http://evil.example/callback",
  "https://claude.ai/cb#fragment",
  "javascript:alert(1)",
  "data:text/html,x",
  "https://user:pass@example.com/",
  "not a url"
]) {
  assert.ok(!isAllowedRedirectUri(bad), bad);
}

// Exact match, except loopback ports (RFC 8252): Claude Code registers without a port.
const claudeCode = ["http://localhost/callback", "http://127.0.0.1/callback"];
assert.ok(redirectUriMatches(claudeCode, "http://localhost:51234/callback"));
assert.ok(redirectUriMatches(claudeCode, "http://127.0.0.1:8080/callback"));
assert.ok(!redirectUriMatches(claudeCode, "http://localhost:51234/other"));
assert.ok(!redirectUriMatches(claudeCode, "https://localhost/callback"));
assert.ok(!redirectUriMatches(["https://claude.ai/api/mcp/auth_callback"], "https://claude.ai/api/mcp/auth_callback/x"));
assert.ok(redirectUriMatches(["https://claude.ai/api/mcp/auth_callback"], "https://claude.ai/api/mcp/auth_callback"));

assert.equal(redirectLabel("https://claude.ai/api/mcp/auth_callback"), "claude.ai");
assert.equal(redirectLabel("http://localhost:4000/callback"), "localhost:4000");
assert.equal(redirectLabel("cursor://anysphere.cursor-retrieval/x"), "anysphere.cursor-retrieval");
assert.ok(sameResource("https://www.seeksmart.in/api/mcp/", "https://www.seeksmart.in/api/mcp"));
assert.ok(!sameResource("https://evil.example/api/mcp", "https://www.seeksmart.in/api/mcp"));
assert.equal(
  withParams("https://app.example/cb?keep=1", { code: "c", iss: "https://www.seeksmart.in", state: null }),
  "https://app.example/cb?keep=1&code=c&iss=https%3A%2F%2Fwww.seeksmart.in"
);

// Client id metadata documents: an https URL with a path.
assert.ok(isMetadataDocumentClientId("https://claude.ai/oauth/claude-code-client-metadata"));
assert.ok(isMetadataDocumentClientId("https://chatgpt.com/oauth/client.json"));
assert.ok(!isMetadataDocumentClientId("https://example.com/"));
assert.ok(!isMetadataDocumentClientId("http://example.com/client.json"));
assert.ok(!isMetadataDocumentClientId("Zx81hQ"));

// Discovery: one exact issuer per address, and only our own addresses.
assert.equal(oauthOrigin("https://www.seeksmart.in/oauth/token"), "https://www.seeksmart.in");
assert.equal(oauthOrigin("http://localhost:3111/x"), "http://localhost:3111");
assert.equal(oauthOrigin("https://attacker.example/oauth/token"), "https://www.seeksmart.in");
const as = authorizationServerMetadata("https://www.seeksmart.in");
assert.equal(as.issuer, "https://www.seeksmart.in");
assert.deepEqual(as.code_challenge_methods_supported, ["S256"]);
assert.ok(as.token_endpoint_auth_methods_supported.includes("none"));
assert.equal(as.client_id_metadata_document_supported, true);
assert.equal(as.authorization_response_iss_parameter_supported, true);
assert.ok(!as.scopes_supported.includes("offline_access"));
const prm = protectedResourceMetadata("https://www.seeksmart.in");
assert.equal(prm.resource, "https://www.seeksmart.in/api/mcp");
assert.deepEqual(prm.authorization_servers, ["https://www.seeksmart.in"]);

// Documents are only fetched from the public internet.
// private_key_jwt (ChatGPT signs this way): a real signature passes, anything off fails.
const audience = "https://www.seeksmart.in/oauth/token";
const appId = "https://app.example/oauth/client.json";
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
const published = [
  { ...rsa.publicKey.export({ format: "jwk" }), kid: "r1" },
  { ...ec.publicKey.export({ format: "jwk" }), kid: "e1" }
];
const now = () => Math.floor(Date.now() / 1000);
function assertion(alg: "RS256" | "ES256", claims: Record<string, unknown> = {}, kid = alg === "RS256" ? "r1" : "e1") {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${encode({ alg, kid, typ: "JWT" })}.${encode({
    aud: audience, exp: now() + 120, iat: now(), iss: appId, jti: randomUUID(), sub: appId, ...claims
  })}`;
  const signature = alg === "RS256"
    ? sign("sha256", Buffer.from(body), rsa.privateKey)
    : sign("sha256", Buffer.from(body), { dsaEncoding: "ieee-p1363", key: ec.privateKey });
  return `${body}.${signature.toString("base64url")}`;
}
const keys = async () => published;

void (async () => {
  await verifyClientAssertion(assertion("RS256"), appId, [audience], keys);
  await verifyClientAssertion(assertion("ES256"), appId, [audience], keys);
  const once = assertion("RS256");
  await verifyClientAssertion(once, appId, [audience], keys);
  await assert.rejects(verifyClientAssertion(once, appId, [audience], keys), /already used/);
  await assert.rejects(verifyClientAssertion(assertion("RS256", { aud: "https://evil.example" }), appId, [audience], keys), /audience/);
  await assert.rejects(verifyClientAssertion(assertion("RS256", { exp: now() - 120 }), appId, [audience], keys), /expired/);
  await assert.rejects(verifyClientAssertion(assertion("RS256", { iss: "https://other.example/c.json" }), appId, [audience], keys), /issuer/);
  await assert.rejects(verifyClientAssertion(assertion("RS256", {}, "e1"), appId, [audience], keys), /signature/);
  const forged = assertion("RS256").split(".");
  forged[1] = Buffer.from(JSON.stringify({ aud: audience, exp: now() + 60, iss: appId, sub: appId })).toString("base64url");
  await assert.rejects(verifyClientAssertion(forged.join("."), appId, [audience], keys), /signature/);
  await assert.rejects(verifyClientAssertion("not.a.jwt", appId, [audience], keys));

  for (const bad of ["http://example.com/x", "https://127.0.0.1/x", "https://10.0.0.5/x", "https://[::1]/x", "https://169.254.169.254/latest", "https://example.com:8443/x"]) {
    await assert.rejects(assertPublicHttpsUrl(bad), bad);
  }
  console.log("OAuth tests passed.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
