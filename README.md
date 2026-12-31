# Africa Civic Commons

Free civic learning on mineral governance, public finance, and accountability.

A pnpm + Turborepo monorepo (`pnpm-workspace.yaml` holds the shared version catalog, the 7-day release cooldown and the allowed install scripts):

| App        | Stack                                                                                                                                           | Port |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| `apps/web` | Next.js 16 (App Router), Clerk, TanStack Query, Tailwind/shadcn                                                                                 | 3000 |
| `apps/api` | NestJS 12 on `@nestjs/platform-node`, Drizzle ORM + Postgres, Clerk token check, Claude grading, `@nestjs/storage` (local disk / Cloudflare R2) | 8000 |

The browser only talks to the web origin: Next rewrites `/api/*` to the Nest API (`apps/web/next.config.mjs`), so there's no CORS. The browser client sends the Clerk session token as `Authorization: Bearer`, and Nest verifies it. A future mobile app calls the API directly the same way.

## Run locally

Prerequisites: Node 24+, and Postgres. Docker works:

```bash
docker run -d --name africa-civic-commons-db --restart unless-stopped \
  -e POSTGRES_USER=civic -e POSTGRES_PASSWORD=civic -e POSTGRES_DB=africa_civic_commons \
  -p 127.0.0.1:5434:5432 -v africa-civic-commons-pg:/var/lib/postgresql postgres:18
```

Then:

```bash
pnpm install
cp apps/web/.env.example apps/web/.env   # Clerk keys, API_URL
cp apps/api/.env.example apps/api/.env   # database, Clerk secret, ADMIN_EMAILS, Claude, R2
pnpm db:migrate                       # apply Drizzle migrations
pnpm dev                              # api + web; open http://localhost:3000
```

After changing `apps/api/src/db/schema.ts`: `pnpm db:generate`, then `pnpm db:migrate`.

### Tests

The API's integration tests (`apps/api/test`) run the compiled controllers against a throwaway database, which they migrate and wipe on every run:

```bash
docker exec africa-civic-commons-db createdb -U civic africa_civic_commons_test   # once
TEST_DATABASE_URL=postgresql://civic:civic@localhost:5434/africa_civic_commons_test pnpm test
```

CI runs them against a Postgres service on every push. `pnpm --filter web test` checks the web proxy's rules and needs no database.

### Starter courses

`pnpm --filter api db:seed` adds the starter courses. Quiz questions hold the answers, so they aren't in the repository: put them in `apps/api/scripts/seed-questions.local.json` (`{ "<course title>": [questions] }`) before seeding, or add them in the course editor. Without the file the courses are created without quizzes.

## Environment

| Variable                            | Used by  | Purpose                                                                                                                                         |
| ----------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | web      | Clerk, from dashboard.clerk.com → API keys                                                                                                      |
| `CLERK_SECRET_KEY`                  | web, api | Clerk server key; the API verifies session tokens with it                                                                                       |
| `DATABASE_URL`                      | api      | Postgres connection string                                                                                                                      |
| `ADMIN_EMAILS`                      | api      | Comma-separated emails that become admins (stewards) when they sign in, once Clerk has verified the address                                     |
| `ANTHROPIC_API_KEY`                 | api      | AI grading of open-ended quiz answers                                                                                                           |
| `RESEND_API_KEY`                    | api      | Emails the team about contact messages, fellowship applications and reported posts                                                              |
| `CONTACT_EMAIL`, `CONTACT_FROM`     | api      | Team inbox for those emails (defaults to support@centerforgovernance.org) and the verified sender                                               |
| `API_URL`                           | web      | Where `/api` is proxied (default `http://localhost:8000`). Must be set at `next build`                                                          |
| `WEB_ORIGIN`                        | api      | Allowed origins for Clerk tokens in production                                                                                                  |
| `PROXY_SECRET`                      | web, api | One long random value, the same in both (`openssl rand -hex 32`). With it the API trusts the visitor address the web app sends, for rate limits |
| `R2_*`                              | api      | Media storage; see `apps/api/.env.example`                                                                                                      |
| `MEDIA_URL`                         | api      | Optional public R2 custom domain; media is served from it instead of through the API                                                            |
| `NEXT_PUBLIC_MEDIA_URL`             | web      | Same value as `MEDIA_URL`, if that is set, so lessons may show images from it. Must be set at `next build`                                      |
| `SITE_URL`                          | web      | Public site address for canonical URLs, the sitemap and share images                                                                            |

With `NODE_ENV=production` the API refuses to start unless `DATABASE_URL`, `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET`, `WEB_ORIGIN`, `ADMIN_EMAILS`, `PROXY_SECRET` and all `R2_*` are set (`apps/api/src/env.ts`). `GET /api/health` checks the database. In production, set these as platform secrets (Vercel for web, Fly.io for api). The API's `.env` loading is for local dev only, and real environment variables always win.

## Roles

- **Learner** (default): basic access covers general courses, including their quizzes and certificates. An admin can upgrade a learner to full access, which adds country-specific courses for their country, and uploads.
- **Admin**: reviews and publishes submitted courses (`/steward`) and manages access (`/admin/access`). An address in `ADMIN_EMAILS` can't be demoted there; take it out of the variable first.
- **Course author**: anyone who has drafted a course. They moderate its discussion, see its learners, and can invite people by email.

Certificates come only from published courses. A non-admin edit to a published course, or to its lessons or quiz, sends it back to the review queue. Publishing applies to the version the admin opened: if the course has changed since, they are asked to look again. Failed quiz attempts don't reveal the answers, and a learner waits 10 minutes before retaking.

To make an existing user an admin: `UPDATE users SET role = 'admin' WHERE email = '…';`

## Uploads

Lesson videos, audio and toolkits (PDF) go through `POST /api/uploads`, which is open to admins, full-access learners and course authors, and limited to 20 uploads an hour per account. The file type is checked from the file bytes, and files are stored in Cloudflare R2 (`R2_BUCKET`) and served through `/api/uploads/:key` with Range support, or straight from R2 when `MEDIA_URL` is set. Everyone but admins has 5 GB in total. Files are deleted with the course, or the account, that last used them, and an admin can take one down with `DELETE /api/uploads/:key`.

Covers, lesson audio and images in lesson text must be files on this site. Videos may also be YouTube or Vimeo links. Links to other hosts are refused when saving, and left out when reading older courses.
