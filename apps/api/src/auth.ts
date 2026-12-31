import { createClerkClient, verifyToken } from '@clerk/backend';
import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { users, type User } from './db/schema.js';

const secretKey = process.env.CLERK_SECRET_KEY;
export const clerk = createClerkClient({ secretKey });
const authorizedParties = process.env.WEB_ORIGIN?.split(',').map((o) => o.trim());
const adminEmails = () =>
  (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
/** These people become stewards when they sign in, so the role can't be taken away while they are listed. */
export const isListedSteward = (email: string) => adminEmails().includes(email.toLowerCase());

// 'admin' is the stored role; the UI calls these people Stewards.
export const isAdmin = (user: User | null) => user?.role === 'admin';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    const clerkId = token && (await this.verify(token));
    req.user = clerkId ? await this.account(clerkId) : null;
    return true;
  }

  private async verify(token: string): Promise<string | null> {
    try {
      const claims = await verifyToken(token, { secretKey });
      // Browser tokens always name the site they were made for, so check it. Tokens from the mobile app have no
      // azp, and passing authorizedParties to verifyToken would reject them all.
      if (claims.azp && authorizedParties && !authorizedParties.includes(claims.azp)) return null;
      return claims.sub;
    } catch {
      return null;
    }
  }

  private async account(clerkId: string): Promise<User> {
    const [existing] = await this.db.select().from(users).where(eq(users.clerk_id, clerkId));
    // ADMIN_EMAILS bootstraps stewards, so honour it for accounts that existed before the email was added.
    // Removing an email does not demote anyone: stewards revoke access in the app.
    if (existing && (isAdmin(existing) || !isListedSteward(existing.email))) return existing;

    const cu = await clerk.users.getUser(clerkId);
    const primary = cu.primaryEmailAddress;
    const email = primary?.emailAddress ?? '';
    // Anyone can type a listed address at sign-up, so it only counts once Clerk has verified it.
    const role = primary?.verification?.status === 'verified' && isListedSteward(email) ? 'admin' : 'user';
    const [saved] = await this.db
      .insert(users)
      .values({ clerk_id: clerkId, email, full_name: cu.fullName, role })
      .onConflictDoUpdate({
        target: users.clerk_id,
        set: role === 'admin' ? { role } : { clerk_id: clerkId },
      })
      .returning();
    return saved;
  }
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): User | null => {
  return ctx.switchToHttp().getRequest().user ?? null;
});

export const SignedIn = createParamDecorator((_: unknown, ctx: ExecutionContext): User => {
  const user = ctx.switchToHttp().getRequest().user;
  if (!user) throw new UnauthorizedException('Sign in required');
  return user;
});
