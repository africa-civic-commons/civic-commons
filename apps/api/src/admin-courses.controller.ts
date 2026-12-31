import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { StorageDisk } from '@nestjs/storage';
import { and, asc, count, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod/v4';
import { isAdmin, SignedIn } from './auth.js';
import * as s from './db/schema.js';
import type { AudioTrack, User } from './db/schema.js';
import { cleanLesson } from './entities.controller.js';
import { assertMedia, deleteCourseFiles, safeMedia, uploadKeys } from './media.js';
import { contains, paging, type PageQuery } from './paging.js';
import { parseQuestions, type Question } from './quiz.js';

const text = z.string().nullish();
const passMark = 'Pass mark must be 0–100';
// The columns an admin may set; unknown keys are dropped and absent ones left untouched.
const CourseIn = z
  .object({
    title: z.string().trim().min(1, 'Course title is required'),
    pillar: z.string().trim().min(1, 'Pillar is required'),
    code: text,
    summary: text,
    objective: text,
    cover_image: text,
    language: z.string().optional(),
    status: z
      .enum(['draft', 'pending_review', 'published', 'rejected'], { error: 'Invalid status' })
      .optional(),
    review_feedback: text,
    is_starter: z.boolean().optional(),
    pass_mark: z.coerce
      .number({ error: passMark })
      .int(passMark)
      .min(0, passMark)
      .max(100, passMark)
      .optional(),
    scope: z.enum(['general', 'country_specific'], { error: 'Invalid scope' }).optional(),
    country: text,
  })
  .refine(
    (c) => c.scope !== 'country_specific' || c.country?.trim(),
    'Pick a country for a country-specific course',
  );

type LessonIn = {
  id?: string;
  title: string;
  video_url?: string;
  audio_url?: string;
  audio_tracks?: AudioTrack[];
  toolkit_url?: string;
  toolkit_title?: string;
  content?: string;
  duration_minutes?: number;
};
type ModuleIn = { id?: string; title: string; description?: string; lessons: LessonIn[] };
type CourseTree = { course: Record<string, unknown>; modules: ModuleIn[]; questions?: Question[] };

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Validates the editor payload and returns only the columns an admin may set. */
function parseTree(body: any): CourseTree {
  const parsed = CourseIn.safeParse(body?.course ?? {});
  if (!parsed.success) throw new BadRequestException(parsed.error.issues[0].message);
  const course: Record<string, unknown> = parsed.data;
  assertMedia(course);
  if (course.scope === 'general') course.country = null;

  if (!Array.isArray(body?.modules)) throw new BadRequestException('modules must be an array');
  const modules: ModuleIn[] = body.modules
    .filter((m: any) => str(m?.title))
    .map((m: any) => ({
      id: typeof m.id === 'string' ? m.id : undefined,
      title: str(m.title),
      description: str(m.description) || undefined,
      lessons: (Array.isArray(m.lessons) ? m.lessons : [])
        .filter((l: any) => str(l?.title))
        .map((l: any) =>
          cleanLesson({
            id: typeof l.id === 'string' ? l.id : undefined,
            title: str(l.title),
            video_url: str(l.video_url) || undefined,
            audio_url: str(l.audio_url) || undefined,
            audio_tracks: l.audio_tracks ?? undefined,
            toolkit_url: str(l.toolkit_url) || undefined,
            toolkit_title: str(l.toolkit_title) || undefined,
            content: typeof l.content === 'string' ? l.content : undefined,
            duration_minutes: Math.max(1, Math.round(Number(l.duration_minutes) || 8)),
          }),
        ),
    }));
  if (course.status === 'published' && !modules.some((m) => m.lessons.length))
    throw new BadRequestException('A published course needs at least one lesson');

  const questions = body.questions === undefined ? undefined : parseQuestions(body.questions);
  return { course, modules, questions };
}

@Controller('admin/courses')
export class AdminCoursesController {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly disk: StorageDisk,
  ) {}

  @Get()
  async list(@SignedIn() user: User, @Query() query: PageQuery & { status?: unknown }) {
    this.assertAdmin(user);
    const c = s.courses;
    const { limit, offset, needle } = paging(query);
    const where = and(
      contains(needle, c.title, c.code, c.created_by),
      typeof query.status === 'string' ? eq(c.status, query.status) : undefined,
    );
    // Table-qualified by hand: Drizzle leaves columns unqualified in a single-table select,
    // which would make `course_id = id` compare the subquery's own columns.
    const page = this.db
      .select({
        ...getTableColumns(c),
        module_count: sql<number>`(select count(*)::int from ${s.modules} where ${s.modules}.course_id = ${c}.id)`,
        lesson_count: sql<number>`(select count(*)::int from ${s.lessons} where ${s.lessons}.course_id = ${c}.id)`,
        learner_count: sql<number>`(select count(*)::int from ${s.enrollments} where ${s.enrollments}.course_id = ${c}.id)`,
      })
      .from(c)
      .where(where)
      .orderBy(desc(c.updated_date), c.id)
      .limit(limit)
      .offset(offset);
    const [items, total, statuses, enrollments] = await Promise.all([
      page,
      this.db.$count(c, where),
      this.db.select({ status: c.status, n: count() }).from(c).groupBy(c.status),
      this.db.$count(s.enrollments),
    ]);
    const counts = Object.fromEntries(statuses.map((r) => [r.status, r.n]));
    return { items: items.map(safeMedia), total, counts, enrollments };
  }

  @Get(':id')
  async get(@SignedIn() user: User, @Param('id') id: string) {
    this.assertAdmin(user);
    const [course] = await this.db.select().from(s.courses).where(eq(s.courses.id, id));
    if (!course) throw new NotFoundException();
    const [modules, lessons, [quiz]] = await Promise.all([
      this.db.select().from(s.modules).where(eq(s.modules.course_id, id)).orderBy(asc(s.modules.order)),
      this.db.select().from(s.lessons).where(eq(s.lessons.course_id, id)).orderBy(asc(s.lessons.order)),
      this.db.select().from(s.quizzes).where(eq(s.quizzes.course_id, id)).limit(1),
    ]);
    return {
      // Read before its content, so a change in between makes the revision stale and the save or publish is refused.
      course: safeMedia(course),
      modules: modules.map((m) => ({
        ...m,
        lessons: lessons.filter((l) => l.module_id === m.id).map(safeMedia),
      })),
      questions: quiz?.questions ?? [],
      quiz_title: quiz?.title ?? null,
    };
  }

  @Post()
  async create(@SignedIn() user: User, @Body() body: unknown) {
    this.assertAdmin(user);
    const tree = parseTree(body);
    const id = await this.db.transaction(async (tx) => {
      const [course] = await tx
        .insert(s.courses)
        .values({
          ...(tree.course as typeof s.courses.$inferInsert),
          created_by_id: user.id,
          created_by: user.email,
        })
        .returning({ id: s.courses.id });
      await this.saveChildren(tx, course.id, tree, user);
      return course.id;
    });
    return this.get(user, id);
  }

  @Put(':id')
  async update(@SignedIn() user: User, @Param('id') id: string, @Body() body: unknown) {
    this.assertAdmin(user);
    const tree = parseTree(body);
    const opened = (body as { course?: { revision?: unknown } }).course?.revision;
    if (!Number.isInteger(opened)) throw new BadRequestException('Open the course again before saving it');
    await this.db.transaction(async (tx) => {
      const c = s.courses;
      const [course] = await tx.select({ revision: c.revision }).from(c).where(eq(c.id, id)).for('update');
      if (!course) throw new NotFoundException();
      if (course.revision !== opened)
        throw new ConflictException(
          'This course changed after you opened it. Copy anything you want to keep, then reload the page.',
        );
      await tx
        .update(c)
        .set({ ...tree.course, revision: sql`${c.revision} + 1` })
        .where(eq(c.id, id));
      await this.saveChildren(tx, id, tree, user);
    });
    return this.get(user, id);
  }

  @Delete(':id')
  async remove(@SignedIn() user: User, @Param('id') id: string) {
    this.assertAdmin(user);
    // Children cascade in the database. Certificates stay: they carry the course title and must keep verifying.
    const files = await this.db.transaction(async (tx) => {
      const lessons = await tx.select().from(s.lessons).where(eq(s.lessons.course_id, id));
      const [course] = await tx.delete(s.courses).where(eq(s.courses.id, id)).returning();
      if (!course) throw new NotFoundException();
      return uploadKeys(course, lessons);
    });
    await deleteCourseFiles(this.db, this.disk, files);
    return { ok: true };
  }

  /**
   * Upserts modules and lessons by id so existing lesson ids (and learners' progress) survive edits,
   * deletes the ones the editor dropped, and recomputes the course duration from its lessons.
   */
  private async saveChildren(tx: any, courseId: string, tree: CourseTree, user: User) {
    const [oldModules, oldLessons] = await Promise.all([
      tx.select({ id: s.modules.id }).from(s.modules).where(eq(s.modules.course_id, courseId)),
      tx.select({ id: s.lessons.id }).from(s.lessons).where(eq(s.lessons.course_id, courseId)),
    ]);
    const known = (rows: { id: string }[]) => new Set(rows.map((r) => r.id));
    const moduleIds = known(oldModules);
    const lessonIds = known(oldLessons);
    const keptModules = new Set<string>();
    const keptLessons = new Set<string>();
    let lessonOrder = 1;
    let minutes = 0;

    for (const [mi, m] of tree.modules.entries()) {
      const mData = { title: m.title, description: m.description ?? null, order: mi + 1 };
      let moduleId = m.id && moduleIds.has(m.id) ? m.id : undefined;
      if (moduleId) await tx.update(s.modules).set(mData).where(eq(s.modules.id, moduleId));
      else
        [{ id: moduleId }] = await tx
          .insert(s.modules)
          .values({ ...mData, course_id: courseId, created_by_id: user.id })
          .returning({ id: s.modules.id });
      keptModules.add(moduleId!);

      for (const l of m.lessons) {
        const lData = {
          title: l.title,
          video_url: l.video_url ?? null,
          audio_url: l.audio_url ?? null,
          audio_tracks: l.audio_tracks ?? [],
          toolkit_url: l.toolkit_url ?? null,
          toolkit_title: l.toolkit_title ?? null,
          content: l.content ?? null,
          duration_minutes: l.duration_minutes ?? 8,
          module_id: moduleId!,
          order: lessonOrder++,
        };
        minutes += lData.duration_minutes;
        if (l.id && lessonIds.has(l.id)) {
          await tx.update(s.lessons).set(lData).where(eq(s.lessons.id, l.id));
          keptLessons.add(l.id);
        } else {
          await tx.insert(s.lessons).values({ ...lData, course_id: courseId, created_by_id: user.id });
        }
      }
    }

    const dropped = (all: Set<string>, kept: Set<string>) => [...all].filter((id) => !kept.has(id));
    const goneLessons = dropped(lessonIds, keptLessons);
    const goneModules = dropped(moduleIds, keptModules);
    if (goneLessons.length) await tx.delete(s.lessons).where(inArray(s.lessons.id, goneLessons));
    if (goneModules.length) await tx.delete(s.modules).where(inArray(s.modules.id, goneModules));
    await tx.update(s.courses).set({ duration_minutes: minutes }).where(eq(s.courses.id, courseId));

    if (tree.questions) {
      const [quiz] = await tx
        .select({ id: s.quizzes.id })
        .from(s.quizzes)
        .where(eq(s.quizzes.course_id, courseId));
      const title = `${tree.course.title} Final Quiz`;
      if (quiz)
        await tx.update(s.quizzes).set({ title, questions: tree.questions }).where(eq(s.quizzes.id, quiz.id));
      else if (tree.questions.length)
        await tx.insert(s.quizzes).values({
          course_id: courseId,
          title,
          questions: tree.questions,
          created_by_id: user.id,
        });
    }
  }

  private assertAdmin(user: User) {
    if (!isAdmin(user)) throw new ForbiddenException('Stewards only');
  }
}
