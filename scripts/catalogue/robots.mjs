// robots.txt, read the way RFC 9309 describes: the group naming our product token wins,
// otherwise the "*" group; within it the longest matching rule decides, and Allow wins a
// tie. The recheck honours it because the listing standard says a site that refuses
// automated access is not worked around.

/** Parses a robots.txt file into groups of user agents and rules. */
export function parseRobots(text) {
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const rawLine of String(text).replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, "").trim();
    const colon = line.indexOf(":");
    if (colon < 1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (!lastWasAgent || !current) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((key === "allow" || key === "disallow") && current) {
      // An empty Disallow allows everything, so it adds no rule.
      if (value) current.rules.push({ allow: key === "allow", path: value });
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  }
  return groups;
}

// Percent-encoding is compared decoded, so "/preços" and "/pre%C3%A7os" are one path.
// decodeURI leaves reserved characters such as %2F encoded, which keeps them distinct.
function normalise(path) {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

// "*" matches any run of characters and a final "$" anchors the end. Matched by scanning
// with indexOf, in linear time: a regular expression built from a vendor's rule could
// backtrack for minutes on a pattern like "/*a*a*a*a*b".
export function ruleMatches(rule, path) {
  const anchored = rule.endsWith("$");
  const parts = normalise(anchored ? rule.slice(0, -1) : rule).split("*");
  const target = normalise(path);
  if (!target.startsWith(parts[0])) return false;
  let position = parts[0].length;
  if (parts.length === 1) return !anchored || position === target.length;
  for (const part of parts.slice(1, -1)) {
    const found = target.indexOf(part, position);
    if (found === -1) return false;
    position = found + part.length;
  }
  const last = parts.at(-1);
  if (anchored) return target.length - last.length >= position && target.endsWith(last);
  return target.indexOf(last, position) !== -1;
}

// A group is ours when its user-agent value is our product token, compared without case
// and without a version ("SeekSmartCatalogueCheck/1.0" counts; "check" or "S" does not).
const agentName = (value) => value.split("/")[0].trim().toLowerCase();

/** Whether `token` may fetch `pathWithQuery` under the parsed rules. */
export function isAllowed(groups, token, pathWithQuery) {
  const name = token.toLowerCase();
  const own = groups.filter((group) => group.agents.some((agent) => agentName(agent) === name));
  const chosen = own.length ? own : groups.filter((group) => group.agents.includes("*"));
  const rules = chosen.flatMap((group) => group.rules);
  let best = null;
  for (const rule of rules) {
    if (!ruleMatches(rule.path, pathWithQuery)) continue;
    const length = rule.path.replace(/\$$/, "").length;
    if (!best || length > best.length || (length === best.length && rule.allow && !best.allow)) {
      best = { length, allow: rule.allow };
    }
  }
  return best ? best.allow : true;
}
