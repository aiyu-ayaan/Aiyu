-- Per-section permissions of an agent token: {"Projects":"write","Blogs":"read"}. NULL for older tokens, whose
-- "scope" applies to every section; "scope" is 'custom' when this is set.
ALTER TABLE "AgentToken" ADD COLUMN "permissions" TEXT CHECK ("permissions" IS NULL OR json_valid("permissions"));
