import type { StorageDisk } from '@nestjs/storage';
import { asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { PgColumn } from 'drizzle-orm/pg-core';
import * as s from './db/schema.js';
import { unusedKeys } from './media.js';

/** @public used by test/access.test.mjs via dist/, which knip cannot follow */
export const DELETED_POST = 'This post was removed when its author deleted their account.';

/**
 * Removes a member's personal data, as the privacy policy promises. Courses they wrote stay up without
 * an owner, and their discussion posts are blanked rather than deleted, so other people's replies survive.
 * Files they uploaded go too, except those a remaining course uses.
 * Idempotent: the user.deleted webhook repeats what DELETE /api/me has already done.
 */
export async function purgeUser(db: NodePgDatabase, disk: StorageDisk, clerkId: string) {
  await db.transaction(async (tx) => {
    // Locked first, so a rating that is being saved right now waits, and then fails instead of outliving the account.
    const [user] = await tx
      .select({ id: s.users.id })
      .from(s.users)
      .where(eq(s.users.clerk_id, clerkId))
      .for('update');
    if (!user) return;
    const mine = (t: { created_by_id: PgColumn }) => eq(t.created_by_id, user.id);

    const r = s.courseRatings;
    const rated = tx.select({ id: r.course_id }).from(r).where(mine(r));
    // In id order, as every writer locks courses, so two purges can't deadlock.
    const locked = await tx
      .select({ id: s.courses.id })
      .from(s.courses)
      .where(or(mine(s.courses), inArray(s.courses.id, rated)))
      .orderBy(asc(s.courses.id))
      .for('update');
    await tx.delete(r).where(mine(r));
    if (locked.length)
      await tx
        .update(s.courses)
        .set({
          rating_total: sql`(select coalesce(sum(${r.rating}), 0)::int from ${r} where ${r.course_id} = ${s.courses.id})`,
          rating_count: sql`(select count(*)::int from ${r} where ${r.course_id} = ${s.courses.id})`,
        })
        .where(
          inArray(
            s.courses.id,
            locked.map((c) => c.id),
          ),
        );
    for (const t of [s.enrollments, s.quizAttempts, s.certificates, s.postReports]) {
      await tx.delete(t).where(mine(t));
    }
    await tx
      .update(s.discussionPosts)
      .set({ author_name: 'Deleted account', body: DELETED_POST, created_by_id: null, edited_date: null })
      .where(mine(s.discussionPosts));
    await tx.update(s.courses).set({ created_by_id: null, created_by: null }).where(mine(s.courses));
    for (const t of [s.modules, s.lessons, s.quizzes]) {
      await tx.update(t).set({ created_by_id: null }).where(mine(t));
    }
    await tx.delete(s.users).where(eq(s.users.id, user.id));

    // Last, and inside the transaction: if storage fails nothing is committed, and the webhook tries again.
    const files: string[] = [];
    for await (const f of disk.listAll({ prefix: `${user.id}-` })) files.push(f.key);
    const unused = await unusedKeys(tx, files);
    if (unused.length) await disk.delete(unused);
  });
}
