-- Personal keys for the MCP server. Only a hash of each key is stored.
CREATE TABLE "mcp_keys" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "hint" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "last_used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mcp_keys_pkey" PRIMARY KEY ("id"),
    -- The app allows six months, to the end of that day. This is the backstop.
    CONSTRAINT "mcp_keys_max_life" CHECK ("expires_at" <= "created_at" + INTERVAL '6 months 1 day')
);

CREATE UNIQUE INDEX "mcp_keys_key_hash_key" ON "mcp_keys"("key_hash");

CREATE INDEX "mcp_keys_user_id_created_at_idx" ON "mcp_keys"("user_id", "created_at");

ALTER TABLE "mcp_keys" ADD CONSTRAINT "mcp_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Supabase opens public tables to its web API roles. With row security on and no
-- policy, only the app's own connection (the table owner) can read keys.
ALTER TABLE "mcp_keys" ENABLE ROW LEVEL SECURITY;
