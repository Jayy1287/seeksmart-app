-- Supabase publishes every table in the public schema through its web API
-- (PostgREST) to the anon and authenticated roles. SeekSmart never uses that
-- API: the app connects as the table owner, which is not subject to row
-- security. Turning row security on with no policy closes the web API to
-- these tables and changes nothing for the app. mcp_keys already has it.

ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "admin_actions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "admin_users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_runs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "business_functions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "features" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "industries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "industry_opportunities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "opportunities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "opportunity_use_cases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "submissions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tool_alternatives" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tool_features" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tool_industries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tool_likes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tool_use_cases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tools" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "use_cases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "verification_tokens" ENABLE ROW LEVEL SECURITY;
