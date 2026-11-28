-- Deleting a project or app used to leave the links to it behind.
UPDATE "Deployment" SET "projectId" = NULL
 WHERE "projectId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Project" p WHERE p.id = "Deployment"."projectId");
UPDATE "LegalApp" SET "deploymentId" = NULL
 WHERE "deploymentId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Deployment" d WHERE d.id = "LegalApp"."deploymentId");
