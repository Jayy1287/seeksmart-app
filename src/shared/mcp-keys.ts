// Rules for personal MCP keys, shared by the form and the server.
// Days are UTC and written as YYYY-MM-DD; a key works until the end of its last day.

export const MCP_KEY_MAX_MONTHS = 6;
export const MCP_KEY_LIMIT = 5;
export const MCP_KEY_NAME_MAX = 60;

export type McpKeySummary = {
  createdAt: string;
  expiresAt: string;
  hint: string;
  id: string;
  isExpired: boolean;
  lastUsedAt: string | null;
  name: string;
};

export function toDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function addDays(from: Date, days: number) {
  const date = new Date(from);
  date.setUTCDate(date.getUTCDate() + days);
  return toDay(date);
}

/** The last day a key made now may work. 31 August plus six months is 28 February. */
export function latestExpiryDay(now: Date) {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + MCP_KEY_MAX_MONTHS, 1));
  const daysInMonth = new Date(
    Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)
  ).getUTCDate();
  monthStart.setUTCDate(Math.min(now.getUTCDate(), daysInMonth));
  return toDay(monthStart);
}

/** The moment a key expires, or null if the day is invalid, past or beyond the limit. */
export function parseExpiryDay(day: string, now: Date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const expiresAt = new Date(`${day}T23:59:59.999Z`);
  // A date such as 31 February is either invalid or rolls into the next month.
  if (Number.isNaN(expiresAt.getTime()) || toDay(expiresAt) !== day) return null;
  return expiresAt > now && day <= latestExpiryDay(now) ? expiresAt : null;
}
