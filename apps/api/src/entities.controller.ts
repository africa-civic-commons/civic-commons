import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpException,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { StorageDisk } from '@nestjs/storage';
import { and, asc, desc, eq, getTableColumns, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { PgTable } from 'drizzle-orm/pg-core';
import { CurrentUser, isAdmin, SignedIn } from './auth.js';
import * as s from './db/schema.js';
import type { User } from './db/schema.js';
import { assertMedia, deleteCourseFiles, isSiteMedia, safeMedia, uploadKeys } from './media.js';
import { paging } from './paging.js';
import { parseQuestions } from './quiz.js';

type Rule = {
  table: PgTable & Record<string, any>;
  read: (user: User | null) => SQL | undefined;
  write: 'owner' | 'none';
  child?: boolean;
  /** Columns only stewards may filter or sort by, since either would reveal what `redact` hides. */
  hidden?: string[];
  /** `owned` holds the ids of the caller's own courses among the rows. */
  redact?: (row: any, user: User | null, owned: Set<string>) => any;
};
type Tx = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

const own = (t: any, user: User | null) => eq(t.created_by_id, user?.id ?? '__none__');
const ownOrAdmin = (t: any) => (user: User | null) => (isAdmin(user) ? undefined : own(t, user));
const adminOnly = (user: User | null) => (isAdmin(user) ? undefined : sql`false`);
const fullAccess = (user: User | null) => isAdmin(user) || user?.access_level === 'full';

export const courseRead = (user: User | null) => {
  if (isAdmin(user)) return undefined;
  const c = s.courses;
  const published = eq(c.status, 'published');
  return or(
    and(published, eq(c.scope, 'general')),
    user?.country && fullAccess(user)
      ? and(published, eq(c.scope, 'country_specific'), eq(c.country, user.country))
      : undefined,
    user ? own(c, user) : undefined,
  );
};
const inVisibleCourse = (t: any) => (user: User | null) => {
  const where = courseRead(user);
  return where && sql`${t.course_id} in (select ${s.courses.id} from ${s.courses} where ${where})`;
};

const isOwn = (row: any, user: User | null) => !!user && row.created_by_id === user.id;

const redactQuiz = (row: any, user: User | null, owned: Set<string>) =>
  isAdmin(user) || owned.has(row.course_id)
    ? row
    : { ...row, questions: undefined, question_count: (row.questions ?? []).length };

/** Answers, explanations and the grader's feedback are shown only once the learner has passed, so retakes can't harvest the answer key. */
export const redactBreakdown = (breakdown: unknown, passed: boolean | null) =>
  passed || !Array.isArray(breakdown)
    ? breakdown
    : breakdown.map((item) => ({ ...item, answer: undefined, explanation: undefined, feedback: undefined }));

const RULES: Record<string, Rule> = {
  Course: {
    table: s.courses,
    read: courseRead,
    write: 'owner',
    hidden: ['created_by', 'review_feedback'],
    redact: (row, user) =>
      isAdmin(user) || isOwn(row, user) ? row : { ...row, created_by: undefined, review_feedback: undefined },
  },
  Module: { table: s.modules, read: inVisibleCourse(s.modules), write: 'owner', child: true },
  Lesson: { table: s.lessons, read: inVisibleCourse(s.lessons), write: 'owner', child: true },
  Quiz: {
    table: s.quizzes,
    read: inVisibleCourse(s.quizzes),
    write: 'owner',
    child: true,
    hidden: ['questions'],
    redact: redactQuiz,
  },
  QuizAttempt: {
    table: s.quizAttempts,
    read: ownOrAdmin(s.quizAttempts),
    write: 'none',
    hidden: ['questions', 'question_indexes', 'breakdown'],
    redact: (row, user) => ({
      ...row,
      questions: undefined,
      question_indexes: undefined,
      breakdown: isAdmin(user) ? row.breakdown : redactBreakdown(row.breakdown, row.passed),
    }),
  },
  CourseRating: {
    table: s.courseRatings,
    read: inVisibleCourse(s.courseRatings),
    write: 'none',
    hidden: ['created_by_id', 'learner_name'],
    // A name goes with a written review; a bare score stays anonymous.
    redact: (row, user) =>
      isAdmin(user) || isOwn(row, user)
        ? row
        : { ...row, created_by_id: undefined, learner_name: row.review ? row.learner_name : undefined },
  },
  Enrollment: { table: s.enrollments, read: ownOrAdmin(s.enrollments), write: 'none' },
  Certificate: { table: s.certificates, read: ownOrAdmin(s.certificates), write: 'none' },
  ContactMessage: { table: s.contactMessages, read: adminOnly, write: 'none' },
};

const SYSTEM = new Set([
  'id',
  'created_date',
  'updated_date',
  'created_by_id',
  'created_by',
  'rating_total',
  'rating_count',
  'revision',
]);
const COURSE_ADMIN_FIELDS = ['review_feedback', 'is_starter'];
const MAX_ROWS = 200;
const MAX_UNPUBLISHED = 20;
// Toolkits are rendered as links, so only web addresses and uploaded files may be saved.
const isLink = (url: unknown) => typeof url === 'string' && /^(https?:\/\/|\/(?!\/))/i.test(url);
const trimmed = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Checks a lesson's media, toolkit and audio tracks, and keeps only the known track fields. */
export function cleanLesson<T extends { toolkit_url?: unknown; audio_tracks?: unknown }>(lesson: T): T {
  assertMedia(lesson);
  if (lesson.toolkit_url && !isLink(lesson.toolkit_url))
    throw new BadRequestException('The toolkit must be an uploaded PDF or a link starting with https://');
  if (lesson.audio_tracks === undefined) return lesson;
  if (!Array.isArray(lesson.audio_tracks) || lesson.audio_tracks.length > 20)
    throw new BadRequestException('Audio languages must be a list of up to 20');
  const audio_tracks = lesson.audio_tracks
    .map((t) => ({
      language: trimmed(t?.language, 60),
      url: trimmed(t?.url, 2000),
      title: trimmed(t?.title, 200),
    }))
    .filter((t) => t.language || t.url);
  if (audio_tracks.some((t) => !t.language || !t.url || !isSiteMedia(t.url)))
    throw new BadRequestException('Each audio language needs a name and an uploaded file');
  return { ...lesson, audio_tracks };
}
const isPrimitive = (v: unknown) => v === null || ['string', 'number', 'boolean'].includes(typeof v);

function rule(name: string) {
  const r = RULES[name];
  if (!r) throw new NotFoundException('Unknown entity');
  const cols = getTableColumns(r.table);
  const clean = (data: unknown, user: User) => {
    const row: Record<string, unknown> = Object.fromEntries(
      Object.entries(data ?? {}).filter(([k]) => k in cols && !SYSTEM.has(k)),
    );
    if (r.table === s.courses && !isAdmin(user)) {
      for (const k of COURSE_ADMIN_FIELDS) delete row[k];
      if (row.status !== undefined && !['draft', 'pending_review'].includes(row.status as string)) {
        throw new ForbiddenException('Only stewards can publish or reject courses');
      }
    }
    if (r.table === s.courses) assertMedia(row);
    if (r.table === s.quizzes && row.questions !== undefined) row.questions = parseQuestions(row.questions);
    return r.table === s.lessons ? cleanLesson(row) : row;
  };
  const show = (row: any, user: User | null, owned: Set<string>) =>
    safeMedia(r.redact ? r.redact(row, user, owned) : row);
  return { ...r, cols, clean, show };
}

// Postgres error codes -> messages that don't leak schema details.
const PG_ERRORS: Record<string, string> = {
  '23502': 'A required field is missing',
  '23503': 'That course or module does not exist, or they do not belong together',
  '23505': 'That already exists',
  '22P02': 'A field has the wrong type',
};
const badRequest = (err: any): never => {
  if (err instanceof HttpException) throw err;
  const code = err?.cause?.code ?? err?.code;
  throw new BadRequestException(PG_ERRORS[code] ?? 'Could not save that');
};

@Controller('entities/:entity')
export class EntitiesController {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly disk: StorageDisk,
  ) {}

  @Get()
  async list(
    @Param('entity') name: string,
    @CurrentUser() user: User | null,
    @Query('q') rawQ?: string,
    @Query('sort') sort = '-created_date',
    @Query('limit') limit?: string,
    @Query('count') count?: string,
    @Query('page') page?: string,
  ) {
    const e = rule(name);
    const readable = (k: string) => k in e.cols && (isAdmin(user) || !e.hidden?.includes(k));
    let q: Record<string, unknown>;
    try {
      q = JSON.parse(rawQ || '{}');
    } catch {
      throw new BadRequestException('Invalid q');
    }
    const filters = Object.entries(q).map(([k, v]) => {
      if (!readable(k) || !isPrimitive(v)) throw new BadRequestException(`Invalid filter: ${k}`);
      return v === null ? isNull(e.cols[k]) : eq(e.cols[k], v);
    });
    const where = and(...filters, e.read(user));
    if (count) return { count: await this.db.$count(e.table, where) };

    const size = Math.min(Math.max(Math.trunc(Number(limit)) || 100, 1), 500);
    const field = sort.replace(/^-/, '');
    if (!readable(field)) throw new BadRequestException('Invalid sort');
    const items = await this.db
      .select()
      .from(e.table)
      .where(where)
      .orderBy(sort.startsWith('-') ? desc(e.cols[field]) : asc(e.cols[field]), e.cols.id)
      .limit(size)
      .offset(paging({ page }, size).offset);
    const owned = await this.owned(e, items, user);
    const formats = e.table === s.courses ? await this.formats(items.map((c) => c.id as string)) : undefined;
    return {
      items: items.map((row) => ({
        ...e.show(row, user, owned),
        ...(formats && { formats: formats.get(row.id as string) ?? [] }),
      })),
    };
  }

  @Post()
  async create(@Param('entity') name: string, @SignedIn() user: User, @Body() body: unknown) {
    const e = rule(name);
    if (e.write === 'none') throw new ForbiddenException();
    const input = Array.isArray(body) ? body : [body];
    if (!input.length) return [];
    if (input.length > MAX_ROWS) throw new BadRequestException(`Save up to ${MAX_ROWS} at a time`);
    const rows: Record<string, unknown>[] = input.map((d) => ({
      ...e.clean(d, user),
      created_by_id: user.id,
      ...('created_by' in e.cols && { created_by: user.email }),
    }));
    const insert = async (tx: Tx) => {
      await this.assertRoom(tx, e, rows, user);
      return tx.insert(e.table).values(rows).returning();
    };
    const created = await (
      e.child
        ? this.write(
            user,
            rows.map((r) => r.course_id),
            insert,
          )
        : this.db.transaction(insert)
    ).catch(badRequest);
    const owned = await this.owned(e, created, user);
    return Array.isArray(body) ? created.map((r) => e.show(r, user, owned)) : e.show(created[0], user, owned);
  }

  @Get(':id')
  async get(@Param('entity') name: string, @Param('id') id: string, @CurrentUser() user: User | null) {
    const { e, row } = await this.load(name, id, user);
    return e.show(row, user, await this.owned(e, [row], user));
  }

  @Patch(':id')
  async update(
    @Param('entity') name: string,
    @Param('id') id: string,
    @SignedIn() user: User,
    @Body() body: unknown,
  ) {
    const { e, row } = await this.load(name, id, user);
    if (e.write === 'none') throw new ForbiddenException();
    const data = e.clean(body, user);
    if (!Object.keys(data).length) return this.get(name, id, user);
    const isCourse = e.table === s.courses;
    const reviewed = isCourse ? (body as { revision?: unknown } | null)?.revision : undefined;
    if (reviewed !== undefined && !Number.isInteger(reviewed))
      throw new BadRequestException('Invalid revision');
    if (isCourse && data.status === 'published' && reviewed === undefined)
      throw new BadRequestException('Open the course again before publishing it');

    const courses = isCourse ? [id] : [row.course_id, ...('course_id' in data ? [data.course_id] : [])];
    await this.write(user, courses, async (tx) => {
      const [saved] = await tx
        .update(e.table)
        .set(data)
        .where(
          and(
            eq(e.cols.id, id),
            // Another request may have moved or changed the row since it was loaded above.
            isCourse ? undefined : eq(e.cols.course_id, row.course_id),
            reviewed === undefined ? undefined : eq(s.courses.revision, reviewed as number),
          ),
        )
        .returning();
      if (!saved)
        throw new ConflictException('This course changed after you opened it. Review it again first.');
    }).catch(badRequest);
    return this.get(name, id, user);
  }

  @Delete(':id')
  async remove(@Param('entity') name: string, @Param('id') id: string, @SignedIn() user: User) {
    const { e, row } = await this.load(name, id, user);
    if (e.write === 'none') throw new ForbiddenException();
    const isCourse = e.table === s.courses;
    const files = await this.write(user, [isCourse ? id : row.course_id], async (tx) => {
      const content = isCourse ? await tx.select().from(s.lessons).where(eq(s.lessons.course_id, id)) : [];
      await tx.delete(e.table).where(eq(e.cols.id, id));
      return isCourse ? uploadKeys(row, content) : [];
    });
    await deleteCourseFiles(this.db, this.disk, files, isAdmin(user) ? undefined : user.id);
    return { ok: true };
  }

  /** Which of video, audio and text each course's lessons offer, for the icons on course cards. */
  private async formats(ids: string[]) {
    if (!ids.length) return new Map<string, string[]>();
    const l = s.lessons;
    const rows = await this.db
      .select({
        id: l.course_id,
        video: sql<boolean>`bool_or(${l.video_url} <> '')`,
        audio: sql<boolean>`bool_or(${l.audio_url} <> '' or ${l.audio_tracks} <> '[]'::jsonb)`,
        text: sql<boolean>`bool_or(${l.content} <> '')`,
      })
      .from(l)
      .where(inArray(l.course_id, ids))
      .groupBy(l.course_id);
    return new Map(
      rows.map((r) => [r.id, (['video', 'audio', 'text'] as const).filter((f) => r[f])] as const),
    );
  }

  /**
   * Changes a course or its content, with the course locked so a review or another edit can't slip in between. Only
   * its author and stewards may. Every change moves the revision on, and an author's edit to a published course sends
   * it back to the review queue.
   */
  private write<T>(user: User, ids: unknown[], change: (tx: Tx) => Promise<T>): Promise<T> {
    const c = s.courses;
    const wanted = [...new Set(ids)];
    if (wanted.some((id) => typeof id !== 'string')) throw new BadRequestException('course_id is required');
    const these = inArray(c.id, wanted as string[]);
    return this.db.transaction(async (tx) => {
      const locked = await tx
        .select({ created_by_id: c.created_by_id })
        .from(c)
        .where(these)
        .orderBy(asc(c.id))
        .for('update');
      if (!isAdmin(user) && !(locked.length === wanted.length && locked.every((row) => isOwn(row, user))))
        throw new ForbiddenException('Not your course');
      const result = await change(tx);
      await tx
        .update(c)
        .set({
          revision: sql`${c.revision} + 1`,
          ...(!isAdmin(user) && {
            status: sql`case when ${c.status} = 'published' then 'pending_review' else ${c.status} end`,
          }),
        })
        .where(these);
      return result;
    });
  }

  /** Keeps one account from filling the review queue, or a course with more than a steward can review. */
  private async assertRoom(tx: Tx, e: ReturnType<typeof rule>, rows: Record<string, unknown>[], user: User) {
    if (isAdmin(user)) return;
    if (e.table === s.courses) {
      // Locks the account, so two requests can't both fit under the limit.
      await tx.select({ id: s.users.id }).from(s.users).where(eq(s.users.id, user.id)).for('update');
      const waiting = await tx.$count(
        s.courses,
        and(own(s.courses, user), ne(s.courses.status, 'published')),
      );
      if (waiting + rows.length > MAX_UNPUBLISHED)
        throw new BadRequestException(`You can have up to ${MAX_UNPUBLISHED} unpublished courses`);
      return;
    }
    for (const id of new Set(rows.map((r) => r.course_id as string))) {
      const added = rows.filter((r) => r.course_id === id).length;
      if ((await tx.$count(e.table, eq(e.cols.course_id, id))) + added > MAX_ROWS)
        throw new BadRequestException(`A course can have up to ${MAX_ROWS} modules and ${MAX_ROWS} lessons`);
    }
  }

  /** The caller's own courses among these rows. Only quizzes are shown differently to the course's author. */
  private async owned(e: ReturnType<typeof rule>, rows: any[], user: User | null) {
    if (e.table !== s.quizzes || !user || isAdmin(user) || !rows.length) return new Set<string>();
    const c = s.courses;
    const ids = rows.map((r) => r.course_id as string);
    const mine = await this.db
      .select({ id: c.id })
      .from(c)
      .where(and(inArray(c.id, ids), own(c, user)));
    return new Set(mine.map((r) => r.id));
  }

  private async load(name: string, id: string, user: User | null) {
    const e = rule(name);
    const [row] = await this.db
      .select()
      .from(e.table)
      .where(and(eq(e.cols.id, id), e.read(user)))
      .limit(1);
    if (!row) throw new NotFoundException();
    return { e, row };
  }
}
