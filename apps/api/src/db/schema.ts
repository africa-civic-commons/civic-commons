import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { Question } from '../quiz.js';

const base = {
  id: text()
    .primaryKey()
    .$defaultFn(() => randomUUID()),
  created_date: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updated_date: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};
const owned = { ...base, created_by_id: text() };
// Course content and learner records go with their course; certificates deliberately don't.
const courseId = () =>
  text()
    .notNull()
    .references(() => courses.id, { onDelete: 'cascade' });

export const users = pgTable('users', {
  ...base,
  clerk_id: text().notNull().unique(),
  email: text().notNull(),
  full_name: text(),
  role: text().notNull().default('user'),
  access_level: text().notNull().default('basic'),
  country: text(),
  preferred_language: text(),
  pillar: text(),
  onboarded: boolean().notNull().default(false),
  // Days in a row with a completed lesson, kept by LearningController.completeLesson (server dates, UTC).
  streak: integer().notNull().default(0),
  last_active_on: date(),
});

export const courses = pgTable('courses', {
  ...owned,
  created_by: text(),
  title: text().notNull(),
  code: text(),
  pillar: text().notNull(),
  summary: text(),
  objective: text(),
  cover_image: text(),
  language: text().notNull().default('English'),
  duration_minutes: integer(),
  status: text().notNull().default('draft'),
  review_feedback: text(),
  is_starter: boolean().notNull().default(false),
  pass_mark: integer().notNull().default(70),
  scope: text().notNull().default('general'),
  country: text(),
  // Kept in sync by LearningController.rate so lists can show ratings without a join.
  rating_total: integer().notNull().default(0),
  rating_count: integer().notNull().default(0),
  // Goes up with every change to the course or its content, so a steward publishes exactly what they reviewed.
  revision: integer().notNull().default(0),
});

export const modules = pgTable(
  'modules',
  {
    ...owned,
    course_id: courseId(),
    title: text().notNull(),
    description: text(),
    order: integer(),
  },
  // The unique pair is what lessons point at, so a lesson can't sit in another course's module.
  (t) => [index().on(t.course_id), unique().on(t.id, t.course_id)],
);

export type AudioTrack = { language: string; url: string; title?: string };

export const lessons = pgTable(
  'lessons',
  {
    ...owned,
    course_id: courseId(),
    module_id: text().notNull(),
    title: text().notNull(),
    order: integer(),
    video_url: text(),
    // Lightweight narration for low-bandwidth learners.
    audio_url: text(),
    // The same lesson spoken in other languages and dialects.
    audio_tracks: jsonb().$type<AudioTrack[]>().notNull().default([]),
    // A file learners can keep and use, such as a contact sheet (PDF upload or web link).
    toolkit_url: text(),
    toolkit_title: text(),
    content: text(),
    duration_minutes: integer().notNull().default(8),
  },
  (t) => [
    index().on(t.course_id),
    foreignKey({ columns: [t.module_id, t.course_id], foreignColumns: [modules.id, modules.course_id] })
      .onDelete('cascade')
      .onUpdate('cascade'),
  ],
);

export const quizzes = pgTable(
  'quizzes',
  {
    ...owned,
    course_id: courseId(),
    title: text(),
    questions: jsonb().$type<Question[]>().notNull().default([]),
  },
  (t) => [unique().on(t.course_id)],
);

export const quizAttempts = pgTable(
  'quiz_attempts',
  {
    ...owned,
    course_id: courseId(),
    quiz_id: text(),
    question_indexes: integer().array().notNull().default([]),
    // The drawn questions as they were shown, answers included: grading must not follow later quiz edits.
    questions: jsonb().$type<Question[]>().notNull().default([]),
    breakdown: jsonb(),
    submitted_date: timestamp({ withTimezone: true }),
    score: integer(),
    correct: integer(),
    total: integer(),
    passed: boolean(),
  },
  (t) => [
    index().on(t.created_by_id),
    // One open attempt per learner and course, so nobody can collect attempts to get around the cooldown.
    uniqueIndex()
      .on(t.created_by_id, t.course_id)
      .where(sql`${t.submitted_date} is null`),
  ],
);

export const enrollments = pgTable(
  'enrollments',
  {
    ...owned,
    course_id: courseId(),
    status: text().notNull().default('active'),
    completed_lesson_ids: text().array().notNull().default([]),
    last_lesson_id: text(),
  },
  (t) => [unique().on(t.created_by_id, t.course_id)],
);

/** Learners a moderator keeps out of a course discussion. Apart from enrollments, so enrolling again doesn't lift it. */
export const discussionBlocks = pgTable(
  'discussion_blocks',
  {
    user_id: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    course_id: courseId(),
  },
  (t) => [primaryKey({ columns: [t.user_id, t.course_id] })],
);

export const certificates = pgTable(
  'certificates',
  {
    ...owned,
    course_id: text().notNull(),
    course_title: text(),
    learner_name: text(),
    issued_on: date(),
    verification_code: text().notNull().unique(),
    score: integer(),
  },
  (t) => [unique().on(t.created_by_id, t.course_id)],
);

export const courseRatings = pgTable(
  'course_ratings',
  {
    ...base,
    created_by_id: text().references(() => users.id, { onDelete: 'cascade' }),
    course_id: courseId(),
    rating: integer().notNull(),
    review: text(),
    learner_name: text(),
  },
  (t) => [unique().on(t.created_by_id, t.course_id), index().on(t.course_id)],
);

/** The private course discussion. Replies point at a top-level post; threads are one level deep. */
export const discussionPosts = pgTable(
  'discussion_posts',
  {
    ...owned,
    course_id: courseId(),
    parent_id: text().references((): AnyPgColumn => discussionPosts.id, { onDelete: 'cascade' }),
    author_name: text(),
    body: text().notNull(),
    edited_date: timestamp({ withTimezone: true }),
    hidden: boolean().notNull().default(false),
  },
  (t) => [index().on(t.course_id)],
);

export const postReports = pgTable(
  'post_reports',
  {
    ...owned,
    course_id: courseId(),
    post_id: text()
      .notNull()
      .references(() => discussionPosts.id, { onDelete: 'cascade' }),
    reason: text(),
    // The post as it read when it was reported; its author may edit it afterwards.
    reported_body: text(),
    resolved: boolean().notNull().default(false),
  },
  (t) => [unique().on(t.created_by_id, t.post_id), index().on(t.course_id)],
);

export type User = typeof users.$inferSelect;

export const contactMessages = pgTable('contact_messages', {
  ...base,
  name: text().notNull(),
  email: text().notNull(),
  topic: text().notNull(),
  role: text().notNull(),
  message: text().notNull(),
});

/** Counters for the hourly request limits (see throttle.ts), so they survive restarts and cover every machine. */
export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text().primaryKey(),
    hits: integer().notNull(),
    expires_date: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.expires_date)],
);
