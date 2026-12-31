import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Query,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { StorageDisk } from '@nestjs/storage';
import { desc, eq, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { z } from 'zod/v4';
import { purgeUser } from './account.js';
import { clerk, isAdmin, isListedSteward, SignedIn } from './auth.js';
import { users, type User } from './db/schema.js';
import { contains, paging, type PageQuery } from './paging.js';

// ponytail: copies of the lists in apps/web/src/lib/civic.js; move to a shared package if they start drifting.
const COUNTRIES = [
  'Ghana',
  'DR Congo',
  'Zambia',
  'Zimbabwe',
  'Nigeria',
  'Kenya',
  'South Africa',
  'Senegal',
  "Côte d'Ivoire",
  'Tanzania',
  'Uganda',
  'Rwanda',
  'Ethiopia',
  'Egypt',
  'Morocco',
  'Other',
] as const;
const LANGUAGES = ['English', 'Twi', 'Ewe', 'Dagbani', 'Yoruba', 'Igbo', 'Hausa'] as const;
const PILLARS = [
  'critical_minerals',
  'public_finance',
  'subnational_governance',
  'climate_environment',
  'access_to_information',
] as const;

// Every field is optional so onboarding can save one answer per step.
const Profile = z.strictObject({
  full_name: z.string().trim().min(2).max(100).optional(),
  country: z.enum(COUNTRIES).optional(),
  preferred_language: z.enum(LANGUAGES).optional(),
  pillar: z.enum(PILLARS).nullable().optional(),
  onboarded: z.literal(true).optional(),
});

const AccessChange = z.strictObject({
  access_level: z.enum(['basic', 'full']).optional(),
  role: z.enum(['user', 'admin']).optional(),
});
const log = new Logger('Users');

@Controller()
export class UsersController {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly disk: StorageDisk,
  ) {}

  @Get('me')
  me(@SignedIn() user: User) {
    return user;
  }

  @Patch('me')
  async updateMe(@SignedIn() user: User, @Body() body: unknown) {
    const parsed = Profile.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException('Please check your profile details and try again.');
    const data = parsed.data;
    if (data.onboarded && !(data.full_name ?? user.full_name)) {
      throw new BadRequestException('Add your name to finish setting up.');
    }
    if (!Object.keys(data).length) return user;
    const [updated] = await this.db.update(users).set(data).where(eq(users.id, user.id)).returning();
    return updated;
  }

  /** Deletes the Clerk account first: if our purge then fails, the user.deleted webhook retries it. */
  @Delete('me')
  @HttpCode(204)
  async deleteMe(@SignedIn() user: User) {
    await clerk.users.deleteUser(user.clerk_id).catch((err: { status?: number }) => {
      if (err.status !== 404) throw err;
    });
    await purgeUser(this.db, this.disk, user.clerk_id);
    log.log(`User ${user.id} deleted their account`);
  }

  /** Stewards first, then full access, so everyone with extra rights stays in view however many people sign up. */
  @Get('users')
  async list(@SignedIn() user: User, @Query() query: PageQuery) {
    if (!isAdmin(user)) throw new ForbiddenException();
    const { limit, offset, needle } = paging(query);
    const where = contains(needle, users.full_name, users.email, users.country);
    const steward = eq(users.role, 'admin');
    const fullAccess = or(steward, eq(users.access_level, 'full'));
    const [items, total, everyone, full] = await Promise.all([
      this.db
        .select()
        .from(users)
        .where(where)
        .orderBy(desc(sql`${steward}`), desc(sql`${fullAccess}`), desc(users.created_date), users.id)
        .limit(limit)
        .offset(offset),
      this.db.$count(users, where),
      this.db.$count(users),
      this.db.$count(users, fullAccess),
    ]);
    return { items, total, everyone, full };
  }

  @Patch('users/:id')
  async setAccess(@SignedIn() user: User, @Param('id') id: string, @Body() body: unknown) {
    if (!isAdmin(user)) throw new ForbiddenException();
    const parsed = AccessChange.safeParse(body ?? {});
    if (!parsed.success || !Object.keys(parsed.data).length)
      throw new BadRequestException('Invalid access change');
    const { role } = parsed.data;
    // Stewards can't change their own role, so there is always at least one steward left.
    if (role && id === user.id) throw new BadRequestException('Ask another steward to change your role');
    const [target] = await this.db.select().from(users).where(eq(users.id, id));
    if (role === 'user' && target && isListedSteward(target.email))
      throw new BadRequestException(
        'This person is listed in ADMIN_EMAILS, so they would become a steward again on their next visit. Ask whoever runs the server to remove them from that list first.',
      );
    const [updated] = await this.db.update(users).set(parsed.data).where(eq(users.id, id)).returning();
    if (!updated) throw new NotFoundException();
    if (role) log.log(`Steward ${user.id} set role of user ${id} to ${role}`);
    return updated;
  }
}
