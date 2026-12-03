ALTER TABLE "employees" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "boards_access" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "analytics_access" boolean DEFAULT true NOT NULL;--> statement-breakpoint
UPDATE "employees" SET "username" = "sub"."candidate"
FROM (
  SELECT "id",
    lower(coalesce(split_part("email", '@', 1), 'user')) ||
    CASE
      WHEN row_number() OVER (
        PARTITION BY lower(coalesce(split_part("email", '@', 1), 'user'))
        ORDER BY "created_at"
      ) > 1
      THEN '-' || (row_number() OVER (
        PARTITION BY lower(coalesce(split_part("email", '@', 1), 'user'))
        ORDER BY "created_at"
      ) - 1)::text
      ELSE ''
    END AS "candidate"
  FROM "employees"
) AS "sub"
WHERE "employees"."id" = "sub"."id";--> statement-breakpoint
ALTER TABLE "employees" ALTER COLUMN "username" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_username_unique" UNIQUE("username");