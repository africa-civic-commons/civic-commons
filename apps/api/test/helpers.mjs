// Shared by the test files, which run one after another because every test wipes the same database.
// Uses a throwaway Postgres: TEST_DATABASE_URL (never DATABASE_URL).
import assert from 'node:assert/strict';
import { after, before, beforeEach } from 'node:test';
import { InMemoryDisk } from '@nestjs/storage';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import * as s from '../dist/db/schema.js';
import { AdminCoursesController } from '../dist/admin-courses.controller.js';
import { DiscussionController } from '../dist/discussion.controller.js';
import { EntitiesController } from '../dist/entities.controller.js';
import { LearningController } from '../dist/learning.controller.js';
import { UsersController } from '../dist/users.controller.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || url === process.env.DATABASE_URL) {
  throw new Error('Set TEST_DATABASE_URL to a throwaway database (it is wiped on every run).');
}
export { s };
export const db = drizzle(url);
export const disk = new InMemoryDisk({ publicUrl: 'http://localhost:3000/api/uploads' });
export const entities = new EntitiesController(db, disk);
export const learning = new LearningController(db);
export const adminCourses = new AdminCoursesController(db, disk);
export const discussion = new DiscussionController(db);
export const users = new UsersController(db, disk);

export const rejects = (promise, status) => assert.rejects(promise, (err) => err.getStatus?.() === status);

let n = 0;
export async function makeUser(fields = {}) {
  n += 1;
  const [user] = await db
    .insert(s.users)
    .values({ clerk_id: `test_${n}`, email: `u${n}@example.com`, full_name: `User ${n}`, ...fields })
    .returning();
  return user;
}

/** A course with one lesson and a two-question multiple-choice quiz (no AI grading needed). */
export async function makeCourse(owner, fields = {}) {
  const [course] = await db
    .insert(s.courses)
    .values({
      title: 'Budgets 101',
      pillar: 'public_finance',
      created_by_id: owner.id,
      pass_mark: 50,
      ...fields,
    })
    .returning();
  const [mod] = await db
    .insert(s.modules)
    .values({ course_id: course.id, title: 'M1', order: 1, created_by_id: owner.id })
    .returning();
  const [lesson] = await db
    .insert(s.lessons)
    .values({ course_id: course.id, module_id: mod.id, title: 'L1', order: 1, created_by_id: owner.id })
    .returning();
  const questions = [0, 1].map((i) => ({
    type: 'multiple_choice',
    question: `Q${i}`,
    options: ['right', 'wrong'],
    correct_index: 0,
    explanation: 'because',
  }));
  await db.insert(s.quizzes).values({ course_id: course.id, questions, created_by_id: owner.id });
  return { course, mod, lesson };
}

export async function finishLessons(user, courseId, lessonId) {
  await learning.enroll(user, courseId);
  await learning.completeLesson(user, lessonId);
}

before(async () => {
  await migrate(db, { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
});
beforeEach(async () => {
  disk.clear();
  await db.execute(
    sql`truncate users, courses, modules, lessons, quizzes, quiz_attempts, enrollments, certificates, course_ratings, discussion_posts, post_reports, contact_messages, discussion_blocks, rate_limits cascade`,
  );
});
after(() => db.$client.end());
