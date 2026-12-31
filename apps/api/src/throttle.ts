import { createHash, timingSafeEqual } from 'node:crypto';
import { type ExecutionContext, Injectable } from '@nestjs/common';
import { normalizeIp, ThrottlerGuard, ThrottlerStorageService } from '@nestjs/throttler';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { rateLimits } from './db/schema.js';

const digest = (v: string) => createHash('sha256').update(v).digest();
const header = (req: Record<string, any>, name: string) => {
  const v = req.headers[name];
  return typeof v === 'string' ? v.trim() : '';
};

/**
 * The address anonymous callers are counted under. The API is public, so any header a caller can write is ignored:
 * the web app names its visitor in x-client-ip and proves it is the web app with PROXY_SECRET, and everyone else is
 * the address that connected to Fly's edge.
 *
 * @public used by test/security.test.mjs via dist/, which knip cannot follow
 */
export function clientIp(req: Record<string, any>): string {
  const secret = process.env.PROXY_SECRET;
  const fromWeb = !!secret && timingSafeEqual(digest(secret), digest(header(req, 'x-proxy-secret')));
  return normalizeIp((fromWeb && header(req, 'x-client-ip')) || header(req, 'fly-client-ip') || req.ip || '');
}

const HOUR = 60 * 60 * 1000;

/** Hourly limits are counted in Postgres, because machines stop when idle; the per-minute ones stay in memory. */
export class PgThrottlerStorage extends ThrottlerStorageService {
  constructor(private readonly db: NodePgDatabase) {
    super();
  }

  override async increment(key: string, ttl: number, limit: number, blockDuration: number, name: string) {
    // ponytail: per-minute counters are per machine; count them in Postgres too if the API runs on many.
    if (ttl < HOUR) return super.increment(key, ttl, limit, blockDuration, name);
    const t = rateLimits;
    const expires = sql`now() + ${ttl} * interval '1 millisecond'`;
    const [r] = await this.db
      .insert(t)
      .values({ key, hits: 1, expires_date: expires })
      .onConflictDoUpdate({
        target: t.key,
        set: {
          hits: sql`case when ${t.expires_date} <= now() then 1 else ${t.hits} + 1 end`,
          expires_date: sql`case when ${t.expires_date} <= now() then ${expires} else ${t.expires_date} end`,
        },
      })
      .returning({
        hits: t.hits,
        left: sql<number>`ceil(extract(epoch from ${t.expires_date} - now()))::int`,
      });
    if (r.hits === 1)
      await this.db.execute(
        sql`delete from ${t} where key in (select key from ${t} where expires_date <= now() limit 1000 for update skip locked)`,
      );
    return { totalHits: r.hits, timeToExpire: r.left, isBlocked: r.hits > limit, timeToBlockExpire: r.left };
  }
}

/** Signed-in callers are limited per account, everyone else per IP. Runs after AuthGuard sets req.user. */
@Injectable()
export class Throttle extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, any>) {
    return req.user?.id ?? clientIp(req);
  }
}

/**
 * Runs before AuthGuard, because checking a made-up token can cost a call to Clerk. The limit is high: a whole
 * school can share one address, and Throttle still applies the real limits afterwards.
 */
@Injectable()
export class TokenThrottle extends ThrottlerGuard {
  protected override async shouldSkip(ctx: ExecutionContext) {
    return !ctx.switchToHttp().getRequest().headers.authorization;
  }
  override async canActivate(ctx: ExecutionContext) {
    if (await this.shouldSkip(ctx)) return true;
    const minute = 60_000;
    const key = `token:${clientIp(ctx.switchToHttp().getRequest())}`;
    const hit = await this.storageService.increment(key, minute, 3000, minute, 'token');
    if (hit.isBlocked)
      await this.throwThrottlingException(ctx, { ...hit, limit: 3000, ttl: minute, key, tracker: key });
    return true;
  }
}
