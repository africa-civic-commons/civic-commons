CREATE TABLE "discussion_blocks" (
	"user_id" text NOT NULL,
	"course_id" text NOT NULL,
	CONSTRAINT "discussion_blocks_user_id_course_id_pk" PRIMARY KEY("user_id","course_id")
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"hits" integer NOT NULL,
	"expires_date" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "rate_limits_expires_date_index" ON "rate_limits" USING btree ("expires_date");--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "post_reports" ADD COLUMN "reported_body" text;--> statement-breakpoint
ALTER TABLE "discussion_blocks" ADD CONSTRAINT "discussion_blocks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion_blocks" ADD CONSTRAINT "discussion_blocks_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Keep the discussion blocks that were stored on enrollments.
INSERT INTO "discussion_blocks" ("user_id", "course_id")
SELECT e."created_by_id", e."course_id" FROM "enrollments" e JOIN "users" u ON u."id" = e."created_by_id"
WHERE e."discussion_blocked" ON CONFLICT DO NOTHING;--> statement-breakpoint
ALTER TABLE "enrollments" DROP COLUMN "discussion_blocked";--> statement-breakpoint
-- Lessons filed under another course's module move to a module of their own course, never to the other course.
INSERT INTO "modules" ("id", "course_id", "title", "order")
SELECT md5('unsorted:' || l."course_id")::uuid::text, l."course_id", 'Unsorted lessons',
	(SELECT coalesce(max(x."order"), 0) + 1 FROM "modules" x WHERE x."course_id" = l."course_id")
FROM "lessons" l JOIN "modules" m ON m."id" = l."module_id" WHERE m."course_id" <> l."course_id"
GROUP BY l."course_id" ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "lessons" l SET "module_id" = md5('unsorted:' || l."course_id")::uuid::text
FROM "modules" m WHERE m."id" = l."module_id" AND m."course_id" <> l."course_id";--> statement-breakpoint
ALTER TABLE "modules" ADD CONSTRAINT "modules_id_course_id_unique" UNIQUE("id","course_id");--> statement-breakpoint
ALTER TABLE "lessons" DROP CONSTRAINT "lessons_module_id_modules_id_fk";--> statement-breakpoint
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_module_id_course_id_modules_id_course_id_fk" FOREIGN KEY ("module_id","course_id") REFERENCES "public"."modules"("id","course_id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
-- One quiz per course: keep the oldest that has questions.
DELETE FROM "quizzes" WHERE "id" IN (
	SELECT "id" FROM (
		SELECT "id", row_number() OVER (PARTITION BY "course_id" ORDER BY ("questions" = '[]'::jsonb), "created_date", "id") AS n
		FROM "quizzes"
	) ranked WHERE n > 1
);--> statement-breakpoint
DROP INDEX "quizzes_course_id_index";--> statement-breakpoint
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_course_id_unique" UNIQUE("course_id");--> statement-breakpoint
-- Unsubmitted attempts have no stored questions to grade against, so they go; learners simply start again.
DELETE FROM "quiz_attempts" WHERE "submitted_date" IS NULL;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "questions" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "quiz_attempts_created_by_id_course_id_index" ON "quiz_attempts" USING btree ("created_by_id","course_id") WHERE "quiz_attempts"."submitted_date" is null;--> statement-breakpoint
-- Ratings left behind by deleted accounts, and the totals that counted them.
DELETE FROM "course_ratings" r WHERE NOT EXISTS (SELECT 1 FROM "users" u WHERE u."id" = r."created_by_id");--> statement-breakpoint
UPDATE "courses" c SET
	"rating_total" = (SELECT coalesce(sum(r."rating"), 0)::int FROM "course_ratings" r WHERE r."course_id" = c."id"),
	"rating_count" = (SELECT count(*)::int FROM "course_ratings" r WHERE r."course_id" = c."id")
WHERE c."rating_count" <> (SELECT count(*) FROM "course_ratings" r WHERE r."course_id" = c."id")
	OR c."rating_total" <> (SELECT coalesce(sum(r."rating"), 0) FROM "course_ratings" r WHERE r."course_id" = c."id");--> statement-breakpoint
ALTER TABLE "course_ratings" ADD CONSTRAINT "course_ratings_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
