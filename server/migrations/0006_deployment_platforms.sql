-- Where an app ships: [{"kind":"android","url":"…","provider":"Google Play","channel":"Stable","label":""}, …], the
-- first being its primary. NULL for older apps, which read as one platform from appType / hostedUrl / hostingProvider /
-- environment (still written from the primary platform).
ALTER TABLE "Deployment" ADD COLUMN "platforms" TEXT CHECK ("platforms" IS NULL OR json_valid("platforms"));
