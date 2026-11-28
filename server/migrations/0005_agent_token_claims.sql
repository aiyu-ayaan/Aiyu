-- A token's claims (["projects.create", ...]) and where it works (["api","mcp"]). NULL for older tokens, which keep
-- their scope or section levels and work over MCP only.
ALTER TABLE "AgentToken" ADD COLUMN "claims" TEXT CHECK ("claims" IS NULL OR json_valid("claims"));
ALTER TABLE "AgentToken" ADD COLUMN "channels" TEXT CHECK ("channels" IS NULL OR json_valid("channels"));
