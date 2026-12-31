import { assertEnv } from './env.js';
import { NestFactory } from '@nestjs/core';
import { NodeAdapter } from '@nestjs/platform-node';
import { AppModule } from './app.module.js';

assertEnv();
// No trustProxy: anyone can reach this server and write X-Forwarded-For. clientIp in throttle.ts finds the caller.
const app = await NestFactory.create(AppModule, new NodeAdapter(), {
  rawBody: true, // the Clerk webhook verifies its signature against the exact bytes
});
app.setGlobalPrefix('api');
app.enableShutdownHooks();
await app.listen(process.env.PORT ?? 8000);
