import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DrizzleModule, getDrizzleToken } from '@nestjs/drizzle';
import { StorageModule } from '@nestjs/storage';
import { ThrottlerModule } from '@nestjs/throttler';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { AdminCoursesController } from './admin-courses.controller.js';
import { AuthGuard } from './auth.js';
import { ClerkWebhookController } from './clerk-webhook.controller.js';
import { ContactController } from './contact.controller.js';
import { DiscussionController } from './discussion.controller.js';
import { EntitiesController } from './entities.controller.js';
import { HealthController } from './health.controller.js';
import { LearningController } from './learning.controller.js';
import { PgThrottlerStorage, Throttle, TokenThrottle } from './throttle.js';
import { mediaDisk, UploadsController } from './uploads.controller.js';
import { UsersController } from './users.controller.js';

@Module({
  imports: [
    DrizzleModule.forRoot({ drizzle, connection: process.env.DATABASE_URL! }),
    StorageModule.forRootAsync({ useFactory: () => ({ disks: { media: mediaDisk() } }) }),
    ThrottlerModule.forRootAsync({
      inject: [getDrizzleToken()],
      useFactory: (db: NodePgDatabase) => ({
        throttlers: [{ ttl: 60_000, limit: 300 }],
        storage: new PgThrottlerStorage(db),
      }),
    }),
  ],
  controllers: [
    AdminCoursesController,
    ClerkWebhookController,
    ContactController,
    DiscussionController,
    EntitiesController,
    HealthController,
    UsersController,
    LearningController,
    UploadsController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: TokenThrottle },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: Throttle },
  ],
})
export class AppModule {}
