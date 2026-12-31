import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Throttle } from '@nestjs/throttler';
import { and, asc, count, desc, eq, getTableColumns, inArray, isNull, max, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { isAdmin, SignedIn } from './auth.js';
import { courseRead } from './entities.controller.js';
import * as s from './db/schema.js';
import type { User } from './db/schema.js';
import { sendEmail, teamInbox, webUrl } from './email.js';
import { contains, paging, type PageQuery } from './paging.js';

const HOUR = 60 * 60 * 1000;
const THREADS_PER_PAGE = 20;
const REPLIES_PER_THREAD = 200;
const POSTS_PER_COURSE = 300;
const OPEN_REPORTS_EACH = 20;
const tooMany = (message: string) => new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * The private course discussion, its moderation, and the staff view of who is enrolled.
 * Moderators are admins and the course's author; everyone else must be enrolled and not blocked.
 */
@Controller()
export class DiscussionController {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  /** One page of conversations, newest first, each followed by its replies in the order they were written. */
  @Get('courses/:id/discussion')
  async list(@SignedIn() user: User, @Param('id') courseId: string, @Query() query: PageQuery) {
    const { moderator } = await this.access(courseId, user);
    const p = s.discussionPosts;
    const r = s.postReports;
    const { limit, offset } = paging(query, THREADS_PER_PAGE);
    const visible = and(eq(p.course_id, courseId), moderator ? undefined : eq(p.hidden, false));
    const columns = {
      ...getTableColumns(p),
      // Qualified by hand: Drizzle leaves columns unqualified in a single-table select.
      report_ids: moderator
        ? sql<
            string[]
          >`array(select ${r}.id from ${r} where ${r}.post_id = ${p}.id and not ${r}.resolved order by ${r}.id)`
        : sql<string[]>`'{}'::text[]`,
    };
    const started = and(visible, isNull(p.parent_id));
    const [threads, total, open_reports] = await Promise.all([
      this.db
        .select(columns)
        .from(p)
        .where(started)
        .orderBy(desc(p.created_date), p.id)
        .limit(limit)
        .offset(offset),
      this.db.$count(p, started),
      moderator ? this.db.$count(r, and(eq(r.course_id, courseId), eq(r.resolved, false))) : 0,
    ]);
    // ponytail: the newest 200 replies of each conversation; page them if one ever gets that long.
    const rank = sql<number>`row_number() over (partition by ${p.parent_id} order by ${p.created_date} desc, ${p.id})`;
    const newest = this.db
      .select({ id: p.id, rank: rank.as('rank') })
      .from(p)
      .where(
        and(
          visible,
          inArray(
            p.parent_id,
            threads.map((t) => t.id),
          ),
        ),
      )
      .as('newest');
    const replies = threads.length
      ? await this.db
          .select(columns)
          .from(p)
          .where(
            inArray(
              p.id,
              this.db
                .select({ id: newest.id })
                .from(newest)
                .where(sql`${newest.rank} <= ${REPLIES_PER_THREAD}`),
            ),
          )
          .orderBy(asc(p.created_date), p.id)
      : [];
    return { moderator, posts: [...threads, ...replies], total, open_reports };
  }

  @Post('courses/:id/discussion')
  @Throttle({ default: { limit: 30, ttl: HOUR } })
  async post(
    @SignedIn() user: User,
    @Param('id') courseId: string,
    @Body() b: { body?: unknown; parent_id?: unknown },
  ) {
    const { moderator } = await this.access(courseId, user);
    const body = text(b?.body, 5000);
    if (!body) throw new BadRequestException('Write something first');

    const p = s.discussionPosts;
    let parent_id: string | null = null;
    if (typeof b?.parent_id === 'string') {
      const [parent] = await this.db
        .select()
        .from(p)
        .where(and(eq(p.id, b.parent_id), eq(p.course_id, courseId)));
      if (!parent || (parent.hidden && !moderator)) throw new NotFoundException('That post is gone');
      parent_id = parent.parent_id ?? parent.id;
    }
    if (
      (await this.db.$count(p, and(eq(p.course_id, courseId), eq(p.created_by_id, user.id)))) >=
      POSTS_PER_COURSE
    )
      throw tooMany(`You can have up to ${POSTS_PER_COURSE} posts in one course. Delete some to post again.`);
    const [saved] = await this.db
      .insert(s.discussionPosts)
      .values({
        course_id: courseId,
        parent_id,
        body,
        author_name: user.full_name || 'Learner',
        created_by_id: user.id,
      })
      .returning();
    return saved;
  }

  @Post('discussion/posts/:id/report')
  @Throttle({ default: { limit: 20, ttl: HOUR } })
  @HttpCode(204)
  async report(@SignedIn() user: User, @Param('id') postId: string, @Body('reason') reason: unknown) {
    const post = await this.findPost(postId);
    const { course } = await this.access(post.course_id, user);
    if (post.created_by_id === user.id) throw new BadRequestException('You can’t report your own post');
    if (post.hidden) throw new NotFoundException('A moderator has already hidden that post');
    const r = s.postReports;
    const why = text(reason, 1000) || null;
    const open = await this.db.$count(r, and(eq(r.created_by_id, user.id), eq(r.resolved, false)));
    if (open >= OPEN_REPORTS_EACH)
      throw tooMany('Moderators are still looking at your earlier reports. Please wait for those first.');
    const report = { reason: why, reported_body: post.body };
    // Reporting again after a decision reopens the report; while it is still open, it changes nothing.
    const [added] = await this.db
      .insert(r)
      .values({ ...report, post_id: post.id, course_id: post.course_id, created_by_id: user.id })
      .onConflictDoUpdate({
        target: [r.created_by_id, r.post_id],
        set: { ...report, resolved: false, created_date: new Date() },
        setWhere: eq(r.resolved, true),
      })
      .returning({ id: r.id });
    if (!added) return;

    // Alert the team and the course author, who isn't told who reported it, or anything if the post is their own.
    // Separate messages, so neither sees the other's address. Fire and forget: the reporter shouldn't wait on email.
    const [author] =
      course.created_by_id && course.created_by_id !== post.created_by_id
        ? await this.db
            .select({ email: s.users.email })
            .from(s.users)
            .where(eq(s.users.id, course.created_by_id))
        : [];
    for (const to of [teamInbox(), ...(author ? [[author.email]] : [])])
      void sendEmail({
        to,
        subject: `Post reported in “${course.title}”`,
        text: `A learner reported a post by ${post.author_name || 'a learner'}.\n\nReason: ${why ?? '(none given)'}\n\nPost:\n${post.body.slice(0, 1000)}\n\nReview it: ${webUrl('/moderation')}`,
      });
  }

  /** Posts with open reports on the courses this user moderates (every course for stewards), newest report first. */
  @Get('moderation/reports')
  async openReports(@SignedIn() user: User, @Query() query: PageQuery) {
    const r = s.postReports;
    const p = s.discussionPosts;
    const c = s.courses;
    const { limit, offset } = paging(query);
    const where = and(eq(r.resolved, false), isAdmin(user) ? undefined : eq(c.created_by_id, user.id));
    const newest = max(r.created_date);
    const [items, [{ total }]] = await Promise.all([
      this.db
        .select({
          post_id: p.id,
          body: p.body,
          edited_date: p.edited_date,
          hidden: p.hidden,
          author_name: p.author_name,
          post_date: p.created_date,
          course_id: c.id,
          course_title: c.title,
          reported_date: newest,
          count: count(),
          report_ids: sql<string[]>`array_agg(${r.id})`,
          reasons: sql<
            string[]
          >`coalesce((array_agg(${r.reason} order by ${r.created_date} desc) filter (where ${r.reason} is not null))[1:20], '{}')`,
          // What it said when each report came in: the author may have edited it since.
          reported_bodies: sql<
            string[]
          >`coalesce((array_agg(distinct ${r.reported_body}) filter (where ${r.reported_body} is not null))[1:5], '{}')`,
        })
        .from(r)
        .innerJoin(p, eq(p.id, r.post_id))
        .innerJoin(c, eq(c.id, r.course_id))
        .where(where)
        .groupBy(p.id, c.id)
        .orderBy(desc(newest), p.id)
        .limit(limit)
        .offset(offset),
      this.db
        .select({ total: sql<number>`count(distinct ${r.post_id})::int` })
        .from(r)
        .innerJoin(c, eq(c.id, r.course_id))
        .where(where),
    ]);
    return { items, total };
  }

  /** Authors edit their own text; moderators hide or restore. */
  @Patch('discussion/posts/:id')
  async update(
    @SignedIn() user: User,
    @Param('id') postId: string,
    @Body() b: { hidden?: unknown; body?: unknown; edited_date?: unknown; report_ids?: unknown },
  ) {
    const post = await this.findPost(postId);
    if (b?.body !== undefined) {
      await this.access(post.course_id, user);
      if (post.created_by_id !== user.id) throw new ForbiddenException('You can only edit your own posts');
      if (post.hidden) throw new ForbiddenException('A moderator has hidden this post');
      const body = text(b.body, 5000);
      if (!body) throw new BadRequestException('Write something first');
      const [saved] = await this.db
        .update(s.discussionPosts)
        .set({ body, edited_date: new Date() })
        .where(and(eq(s.discussionPosts.id, post.id), eq(s.discussionPosts.hidden, false)))
        .returning();
      if (!saved) throw new ForbiddenException('A moderator has hidden this post');
      return saved;
    }
    return this.moderate(user, post, b);
  }

  /** Authors and moderators can delete a post; its replies go with it. */
  @Delete('discussion/posts/:id')
  @HttpCode(204)
  async remove(@SignedIn() user: User, @Param('id') postId: string) {
    const post = await this.findPost(postId);
    const { moderator } = await this.access(post.course_id, user);
    if (post.created_by_id !== user.id && !moderator)
      throw new ForbiddenException('You can only delete your own posts');
    await this.db.delete(s.discussionPosts).where(eq(s.discussionPosts.id, post.id));
  }

  /**
   * Hide or restore a post, or dismiss its reports by leaving `hidden` as it is. The decision covers only what the
   * moderator saw: the post as of `edited_date`, and the reports in `report_ids`.
   */
  private async moderate(
    user: User,
    post: typeof s.discussionPosts.$inferSelect,
    b: { hidden?: unknown; edited_date?: unknown; report_ids?: unknown },
  ) {
    const { hidden, edited_date, report_ids } = b ?? {};
    if (typeof hidden !== 'boolean') throw new BadRequestException('hidden must be true or false');
    if (
      edited_date === undefined ||
      !Array.isArray(report_ids) ||
      report_ids.some((id) => typeof id !== 'string')
    )
      throw new BadRequestException('Reload the page to see the latest version of this post');
    await this.assertModerator(post.course_id, user);
    const p = s.discussionPosts;
    const r = s.postReports;
    return this.db.transaction(async (tx) => {
      const [now] = await tx.select().from(p).where(eq(p.id, post.id)).for('update');
      if (!now) throw new NotFoundException('That post is gone');
      const seen = edited_date === null ? null : new Date(edited_date as string).getTime();
      if ((now.edited_date?.getTime() ?? null) !== seen)
        throw new ConflictException(
          'The author edited this post after you opened it. Check the new version first.',
        );
      await tx
        .update(r)
        .set({ resolved: true })
        .where(and(eq(r.post_id, post.id), inArray(r.id, report_ids)));
      const [saved] = await tx.update(p).set({ hidden }).where(eq(p.id, post.id)).returning();
      const left = await tx
        .select({ id: r.id })
        .from(r)
        .where(and(eq(r.post_id, post.id), eq(r.resolved, false)));
      return { ...saved, report_ids: left.map((x) => x.id) };
    });
  }

  @Get('courses/:id/learners')
  async learners(@SignedIn() user: User, @Param('id') courseId: string, @Query() query: PageQuery) {
    const course = await this.assertModerator(courseId, user);
    const e = s.enrollments;
    const qa = s.quizAttempts;
    const c = s.certificates;
    const r = s.postReports;
    const b = s.discussionBlocks;
    const { limit, offset, needle } = paging(query);
    const enrolled = eq(e.course_id, courseId);
    const where = and(enrolled, contains(needle, s.users.full_name, s.users.email, s.users.country));
    const lesson_count = await this.db.$count(s.lessons, eq(s.lessons.course_id, courseId));
    const [learners, [{ total }], everyone, finished, certificates, open_reports] = await Promise.all([
      this.db
        .select({
          id: e.id,
          user_id: e.created_by_id,
          full_name: s.users.full_name,
          email: s.users.email,
          country: s.users.country,
          status: e.status,
          completed: sql<number>`cardinality(${e.completed_lesson_ids})`,
          enrolled_date: e.created_date,
          last_active: e.updated_date,
          discussion_blocked: sql<boolean>`exists (select 1 from ${b} where ${b.course_id} = ${e.course_id} and ${b.user_id} = ${e.created_by_id})`,
          best_score: sql<
            number | null
          >`(select max(${qa}.score) from ${qa} where ${qa}.course_id = ${e}.course_id and ${qa}.created_by_id = ${e}.created_by_id)`,
          certificate_id: sql<
            string | null
          >`(select ${c}.id from ${c} where ${c}.course_id = ${e}.course_id and ${c}.created_by_id = ${e}.created_by_id)`,
        })
        .from(e)
        .leftJoin(s.users, eq(s.users.id, e.created_by_id))
        .where(where)
        .orderBy(desc(e.updated_date), e.id)
        .limit(limit)
        .offset(offset),
      this.db
        .select({ total: count() })
        .from(e)
        .leftJoin(s.users, eq(s.users.id, e.created_by_id))
        .where(where),
      this.db.$count(e, enrolled),
      lesson_count
        ? this.db.$count(e, and(enrolled, sql`cardinality(${e.completed_lesson_ids}) >= ${lesson_count}`))
        : 0,
      this.db.$count(c, eq(c.course_id, courseId)),
      this.db.$count(r, and(eq(r.course_id, courseId), eq(r.resolved, false))),
    ]);
    return {
      course: { id: course.id, title: course.title },
      lesson_count,
      open_reports,
      learners,
      total,
      enrolled: everyone,
      finished,
      certificates,
    };
  }

  /**
   * Stewards enrol someone who already has an account; enrolling twice is a no-op. Course authors only send an
   * invitation, because enrolling shows them the learner's name and country, and would tell them who has an account.
   */
  @Post('courses/:id/learners')
  @Throttle({ default: { limit: 20, ttl: HOUR } })
  async enrollByEmail(@SignedIn() user: User, @Param('id') courseId: string, @Body('email') raw: unknown) {
    const course = await this.assertModerator(courseId, user);
    const email = text(raw, 254).toLowerCase();
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(email)) throw new BadRequestException('Enter an email address');
    if (!isAdmin(user)) {
      if (course.status !== 'published')
        throw new BadRequestException('You can invite learners once the course is published');
      const sent = await sendEmail({
        to: [email],
        subject: `You're invited to “${course.title}”`,
        text: `The author of “${course.title}” on Africa Civic Commons invites you to take the course. It's free.\n\nOpen it and enrol: ${webUrl(`/courses/${course.id}`)}\n\nIf you weren't expecting this, you can ignore it.`,
      });
      if (!sent) throw new ServiceUnavailableException("We couldn't send the invitation. Try again later.");
      return { invited: true };
    }
    const [learner] = await this.db
      .select({ id: s.users.id })
      .from(s.users)
      .where(sql`lower(${s.users.email}) = ${email}`);
    if (!learner)
      throw new NotFoundException('No account uses that email yet. Ask them to sign up, then add them.');
    const [added] = await this.db
      .insert(s.enrollments)
      .values({ course_id: courseId, created_by_id: learner.id })
      .onConflictDoNothing()
      .returning({ id: s.enrollments.id });
    return { added: !!added };
  }

  @Patch('courses/:id/learners/:enrollmentId')
  async setAccess(
    @SignedIn() user: User,
    @Param('id') courseId: string,
    @Param('enrollmentId') enrollmentId: string,
    @Body('discussion_blocked') blocked: unknown,
  ) {
    if (typeof blocked !== 'boolean')
      throw new BadRequestException('discussion_blocked must be true or false');
    await this.assertModerator(courseId, user);
    const e = s.enrollments;
    const [row] = await this.db
      .select({ user_id: s.users.id })
      .from(e)
      .innerJoin(s.users, eq(s.users.id, e.created_by_id))
      .where(and(eq(e.id, enrollmentId), eq(e.course_id, courseId)));
    if (!row) throw new NotFoundException();
    const b = s.discussionBlocks;
    if (blocked)
      await this.db
        .insert(b)
        .values({ ...row, course_id: courseId })
        .onConflictDoNothing();
    else await this.db.delete(b).where(and(eq(b.user_id, row.user_id), eq(b.course_id, courseId)));
    return { id: enrollmentId, discussion_blocked: blocked };
  }

  /** Unenrol a learner. Their progress goes; an issued certificate and a discussion block stay. */
  @Delete('courses/:id/learners/:enrollmentId')
  @HttpCode(204)
  async unenroll(
    @SignedIn() user: User,
    @Param('id') courseId: string,
    @Param('enrollmentId') enrollmentId: string,
  ) {
    await this.assertModerator(courseId, user);
    const [gone] = await this.db
      .delete(s.enrollments)
      .where(and(eq(s.enrollments.id, enrollmentId), eq(s.enrollments.course_id, courseId)))
      .returning({ id: s.enrollments.id });
    if (!gone) throw new NotFoundException();
  }

  private async access(courseId: string, user: User) {
    const [course] = await this.db
      .select()
      .from(s.courses)
      .where(and(eq(s.courses.id, courseId), courseRead(user)));
    if (!course) throw new NotFoundException('Course not found');
    const moderator = isAdmin(user) || course.created_by_id === user.id;
    if (!moderator) {
      const [e, b] = [s.enrollments, s.discussionBlocks];
      const [enrollment] = await this.db
        .select({ blocked: b.user_id })
        .from(e)
        .leftJoin(b, and(eq(b.course_id, e.course_id), eq(b.user_id, e.created_by_id)))
        .where(and(eq(e.course_id, courseId), eq(e.created_by_id, user.id)));
      if (!enrollment) throw new ForbiddenException('Enroll in this course to join its discussion');
      if (enrollment.blocked)
        throw new ForbiddenException('A moderator has removed you from this discussion');
    }
    return { course, moderator };
  }

  private async assertModerator(courseId: string, user: User) {
    const { course, moderator } = await this.access(courseId, user);
    if (!moderator) throw new ForbiddenException('Only moderators can do that');
    return course;
  }

  private async findPost(id: string) {
    const [post] = await this.db.select().from(s.discussionPosts).where(eq(s.discussionPosts.id, id));
    if (!post) throw new NotFoundException('That post is gone');
    return post;
  }
}
