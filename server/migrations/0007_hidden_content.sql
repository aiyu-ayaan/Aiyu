-- Hidden items stay in the admin but leave the public site, its feeds and the sitemap. Like "Social"."isHidden".
ALTER TABLE "Project" ADD COLUMN "isHidden" INTEGER NOT NULL DEFAULT 0 CHECK ("isHidden" IN (0, 1));
ALTER TABLE "Deployment" ADD COLUMN "isHidden" INTEGER NOT NULL DEFAULT 0 CHECK ("isHidden" IN (0, 1));
ALTER TABLE "Gallery" ADD COLUMN "isHidden" INTEGER NOT NULL DEFAULT 0 CHECK ("isHidden" IN (0, 1));
ALTER TABLE "LegalApp" ADD COLUMN "isHidden" INTEGER NOT NULL DEFAULT 0 CHECK ("isHidden" IN (0, 1));
