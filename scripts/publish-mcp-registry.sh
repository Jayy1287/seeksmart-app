#!/usr/bin/env bash
# Publishes server.json to the official MCP Registry (registry.modelcontextprotocol.io).
# Glama copies from it, and PulseMCP will once its submissions reopen.
#
# The registry checks that we own seeksmart.in through a DNS TXT record on the bare
# domain: "v=MCPv1; k=ed25519; p=<public key>". The private key stays outside the repo:
#   ~/.config/seeksmart/mcp-registry-key.hex   (keep private; never commit)
#   ~/.config/seeksmart/mcp-registry-dns-txt.txt   (the TXT value, safe to share)
#
# To publish a change: bump "version" in server.json (each version is permanent), then
#   brew install mcp-publisher   # once
#   scripts/publish-mcp-registry.sh
set -euo pipefail

cd "$(dirname "$0")/.."
KEY_FILE="${MCP_REGISTRY_KEY_FILE:-$HOME/.config/seeksmart/mcp-registry-key.hex}"
TXT_FILE="$(dirname "$KEY_FILE")/mcp-registry-dns-txt.txt"

[ -r "$KEY_FILE" ] || { echo "Missing private key at $KEY_FILE" >&2; exit 1; }
if [ -r "$TXT_FILE" ] && ! dig +short TXT seeksmart.in | tr -d '"' | grep -qF "$(cat "$TXT_FILE")"; then
  echo "The TXT record is not visible yet. Add this to seeksmart.in (host @) and wait a few minutes:" >&2
  cat "$TXT_FILE" >&2
  exit 1
fi

mcp-publisher validate
mcp-publisher login dns --domain seeksmart.in --private-key-file "$KEY_FILE"
mcp-publisher publish
curl -s "https://registry.modelcontextprotocol.io/v0.1/servers?search=in.seeksmart/catalogue" | head -c 600
echo
