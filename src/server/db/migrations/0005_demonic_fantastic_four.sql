ALTER TABLE "departments" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "departments" SET "position" = "ranked"."rank" - 1
FROM (SELECT "id", row_number() OVER (ORDER BY "name") AS "rank" FROM "departments") AS "ranked"
WHERE "departments"."id" = "ranked"."id";