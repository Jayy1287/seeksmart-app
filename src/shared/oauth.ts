// Facts about SeekSmart's OAuth sign-in for the MCP server, shared by the
// server, the consent page and the dashboard. See docs/MCP.md.

/** The one permission there is: read the public catalogue. */
export const OAUTH_SCOPE = "catalogue:read";

export const ACCESS_TOKEN_SECONDS = 60 * 60;
/** Unused for this long, a connection stops working; each use moves it on. */
export const REFRESH_TOKEN_DAYS = 30;
/**
 * A connection ends about six months after approval, like a key, and the person
 * approves again. 180 days always fits the database's six-month limit.
 */
export const CONNECTION_DAYS = 180;
/** From the authorize link to the code exchange. */
export const REQUEST_MINUTES = 10;

export type OAuthConnectionSummary = {
  id: string;
  appName: string;
  /** Where the app sends people back to, so they can tell look-alike names apart. */
  appHost: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
};
