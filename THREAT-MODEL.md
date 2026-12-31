# Threat model: Africa Civic Commons

<!-- threat-model-format: 1 -->

Draft written from the code. No owner has reviewed it yet. `(assumed)` marks a statement that the repository does not
settle.

## System

Africa Civic Commons is a public civic-learning platform run as a hosted service. Learners take courses, sit quizzes and
earn publicly verifiable certificates. A Next.js web app (Vercel) proxies `/api/*` and `/media/*` to a NestJS API
(Fly.io), which uses Postgres, Cloudflare R2, Clerk, Resend and the Claude API. An Expo mobile app calls the API directly.
The API has its own public hostname, so requests can reach it without passing through the web app.
There is one shared tenant: users are separated by row ownership, role, access level and country, not by organisation.
Tests, `docs/`, `apps/api/scripts/seed.mjs` and `apps/web/scripts/` do not serve requests.

## Principals

- P1 Anonymous visitor: anyone on the internet. Controls: every request to the API and web app, including headers,
  query filters, contact form fields and certificate codes. Trusted for: nothing.
- P2 Learner: anyone who signs up; sign-up is open (assumed). Controls: own profile (including country), quiz answers,
  ratings, discussion posts, reports, and courses they draft. Trusted for: their own records only. With basic access they
  may take quizzes and earn certificates on general courses (confirmed by the owner, 2026-12-31).
- P3 Full-access learner: a learner whom a steward upgraded. Controls: as P2, plus media uploads. Trusted for: reading
  country-specific courses for their country.
- P4 Course author: any signed-in user who has created a course; no approval is needed to become one. Controls: course,
  module, lesson and quiz content, including links and Markdown. Trusted for: moderating their own course, including
  seeing the names and emails of its learners. They can invite people by email but not enrol them.
- P5 Steward (`role = 'admin'`): staff. Controls: all courses, access levels and roles. Trusted for: everything in the app.
- P6 Clerk: identity provider. Controls: session tokens, webhook events, email addresses. Trusted for: identity, and for
  reporting whether a primary email address is verified. User enumeration protection is on in production
  (confirmed by the owner, 2026-12-31).
- P7 Operator: whoever sets environment variables and deploys. Trusted for: everything.

## Assets

- A1 Steward role: gives control of all content, roles and personal data.
- A2 Personal data: names, emails, countries, contact messages, learning records, discussion posts.
- A3 Certificate integrity: a certificate must mean that a named learner passed a reviewed course.
- A4 Quiz answer keys: exposure makes certificates worthless.
- A5 Published content: learners trust it because a steward reviewed it.
- A6 Unpublished and country-specific courses.
- A7 Secrets: Clerk, R2, Anthropic, Resend and database credentials.
- A8 Paid or limited capacity: Claude calls, R2 storage, outgoing email.

## Wanted

- W1 A lower-privileged principal becomes a steward or gains full access. Where: S1, S2, S5. Why: gives A1. (assumed)
- W2 A user reads or changes another user's records or personal data. Where: S2, S3, S4, S5. Why: gives A2. (assumed)
- W3 A certificate is obtained, or its details are forged, without passing a reviewed course. Where: S2, S3. Why: breaks
  A3. (assumed)
- W4 A learner obtains answers before passing. Where: S2, S3. Why: breaks A4. (assumed)
- W5 An author changes what learners see on a published course without a new review. Where: S2, S6. Why: breaks A5.
  (assumed)
- W6 Content from one user runs script, or acts, in another user's session. Where: S6, S7. Why: leads to A1 and A2.
  (assumed)
- W7 An outsider or ordinary learner bypasses a limit to run up paid usage or send email at scale. Where: S3, S4, S6, S8.
  Why: costs A8. (assumed)
- W8 A secret or personal data reaches the browser, logs, the repository or the build image. Where: S1, S7, S9. Why: gives
  A2 or A7. (assumed)

## Not wanted

- N1 Two simultaneous lesson completions by the same learner can lose one completion. Reason: accepted; it affects only
  that learner's own progress. Source: `docs/audit/2026-12-07-codebase-audit.md`, repeated in the 2026-12-09 audit.

## Validation

- V1 A finding names the principal, the request they send, and the path from handler to the affected record or operation.
- V2 A finding about access compares the result with the rules in `RULES` and `courseRead`, and says what the principal
  could already do by design.
- V3 A cost or availability finding states the limit that applies and how it is exceeded.
- V4 Access rules can be checked with `apps/api/test/access.test.mjs` and `security.test.mjs`, which need a throwaway Postgres database.

## Surfaces

### S1 Sign-in and API authentication

- paths: `apps/api/src/auth.ts`, `apps/api/src/app.module.ts`, `apps/api/src/throttle.ts`, `apps/api/src/main.ts`, `apps/api/src/env.ts`, `apps/web/src/proxy.js`, `apps/web/src/lib/AuthContext.jsx`, `apps/web/src/views/SignIn.jsx`, `apps/web/src/views/SignUp.jsx`, `apps/web/src/app/sso-callback/**`, `apps/web/src/app/(protected)/layout.jsx`
- reached by: P1, P2
- input: bearer tokens, forwarded headers, sign-in form fields
- invariants:
  - I1 A caller is identified only by a Clerk token that passes verification. Enforced: `apps/api/src/auth.ts` `AuthGuard.verify`.
  - I2 A token that names an origin (`azp`) is accepted only when that origin is in `WEB_ORIGIN`. Enforced: `apps/api/src/auth.ts` `AuthGuard.verify`.
  - I3 In production the API does not start without its Clerk, origin, admin, webhook, proxy secret and R2 settings. Enforced: `apps/api/src/env.ts` `assertEnv`.
  - I4 Every route has a request limit, counted per account when signed in and per IP address otherwise, unless it is marked `@SkipThrottle`. Requests that carry a token are also limited per IP address before the token is checked. Enforced: `apps/api/src/throttle.ts` `Throttle`, `TokenThrottle`.
  - I39 The address counted for a caller comes from the web app only when it proves itself with `PROXY_SECRET`, and otherwise from Fly's `Fly-Client-IP`, which Fly overwrites (checked on UAT, 2026-12-31). Enforced: `apps/api/src/throttle.ts` `clientIp`; `apps/web/src/proxy.js`.
  - I40 Limits of an hour or more survive a restart and hold across machines. Enforced: `apps/api/src/throttle.ts` `PgThrottlerStorage`.
  - I41 `ADMIN_EMAILS` makes someone a steward only when Clerk reports the address as verified. Enforced: `apps/api/src/auth.ts` `account`.
- sinks: creation of user rows, steward promotion from `ADMIN_EMAILS`

### S2 Generic entity API

- paths: `apps/api/src/entities.controller.ts`, `apps/api/src/db/**`, `apps/api/drizzle/*.sql`
- reached by: P1, P2, P3, P4
- input: entity name, JSON filters, sort field, row bodies, ids
- invariants:
  - I5 Every read applies the entity's `read` rule. Enforced: `apps/api/src/entities.controller.ts` `list`, `load`.
  - I6 Attempts, enrollments, certificates, ratings and contact messages cannot be written here. Enforced: `apps/api/src/entities.controller.ts` `RULES`.
  - I7 Clients cannot set ownership, ids, timestamps or rating totals. Enforced: `apps/api/src/entities.controller.ts` `SYSTEM`.
  - I8 Only a steward can set a course to published or rejected. Enforced: `apps/api/src/entities.controller.ts` `clean`.
  - I9 A non-steward edit to a published course, or to its content, returns it to review. Enforced: `apps/api/src/entities.controller.ts` `write`.
  - I10 Modules, lessons and quizzes can be added, changed or removed only by the owner of their course or a steward. Enforced: `apps/api/src/entities.controller.ts` `write`.
  - I11 Quiz questions are shown only to stewards and the quiz's author. Enforced: `apps/api/src/entities.controller.ts` `redactQuiz`.
  - I42 A course is published only as the revision that the steward opened. Enforced: `apps/api/src/entities.controller.ts` `write`; `apps/api/src/admin-courses.controller.ts` `update`.
  - I43 Callers cannot filter or sort by a column that is hidden from them. Enforced: `apps/api/src/entities.controller.ts` `RULES` (`hidden`).
  - I44 A module, lesson or quiz belongs to one course, and a course has at most one quiz. Enforced: `apps/api/src/db/schema.ts` constraints.
  - I45 A non-steward has at most 20 unpublished courses, and a course at most 200 modules and 200 lessons. Enforced: `apps/api/src/entities.controller.ts` `MAX_UNPUBLISHED`, `MAX_ROWS`.
- sinks: database reads and writes on every table in `RULES`

### S3 Learning, quizzes and certificates

- paths: `apps/api/src/learning.controller.ts`, `apps/api/src/grade.ts`
- reached by: P1, P2, P3, P4
- input: course, lesson and attempt ids, quiz answers, ratings, certificate codes
- invariants:
  - I12 The server picks the questions and computes the score. Enforced: `apps/api/src/learning.controller.ts` `startQuiz`, `submitQuiz`.
  - I13 A quiz starts only after every lesson in the course is complete. Enforced: `apps/api/src/learning.controller.ts` `startQuiz`.
  - I14 An attempt is submitted once, by the learner who started it. Enforced: `apps/api/src/learning.controller.ts` `submitQuiz`.
  - I15 A failed attempt does not reveal answers, explanations or grader feedback. Enforced: `apps/api/src/entities.controller.ts` `redactBreakdown`.
  - I16 Certificates are issued only for a pass on a published course. Enforced: `apps/api/src/learning.controller.ts` `submitQuiz`.
  - I46 A learner has one open attempt per course, graded against the questions it was started with, and the 10-minute wait applies to starting and submitting. Enforced: `apps/api/src/db/schema.ts` constraint; `apps/api/src/learning.controller.ts` `startQuiz`, `submitQuiz`.
  - I47 Each open-ended answer is graded in its own request, and one that addresses the grader is marked wrong. The model decides both, so this reduces the risk of a manipulated verdict but does not remove it. Enforced: `apps/api/src/grade.ts` `gradeAnswer`.
  - I17 Public verification returns only the course title, learner name, issue date and code. Enforced: `apps/api/src/learning.controller.ts` `verify`.
- sinks: Claude grading calls, certificate creation, rating totals

### S4 Discussion, moderation and learner lists

- paths: `apps/api/src/discussion.controller.ts`, `apps/api/src/email.ts`
- reached by: P2, P3, P4
- input: posts, replies, reports, learner email addresses, moderation flags
- invariants:
  - I18 Discussion is limited to enrolled learners who are not blocked, and to moderators. A block outlasts unenrolling. Enforced: `apps/api/src/discussion.controller.ts` `access`.
  - I19 Moderation and learner lists are limited to stewards and the course's author. Enforced: `apps/api/src/discussion.controller.ts` `assertModerator`.
  - I20 Only the author of a post can edit its text, and not while it is hidden. Enforced: `apps/api/src/discussion.controller.ts` `update`.
  - I48 A moderation decision covers only the text and reports that the moderator saw. Enforced: `apps/api/src/discussion.controller.ts` `moderate`.
  - I49 Report emails do not name the reporter, and are not sent to the author of the reported post. Enforced: `apps/api/src/discussion.controller.ts` `report`.
  - I50 A course author cannot learn from an invitation whether an address has an account. Enforced: `apps/api/src/discussion.controller.ts` `enrollByEmail`.
  - I51 Posts are limited to 300 per account in a course, and open reports to 20 per account. Enforced: `apps/api/src/discussion.controller.ts` `post`, `report`.
- sinks: email to the team and the course author, learner personal data, deletion of learner progress

### S5 Users, stewards and account deletion

- paths: `apps/api/src/users.controller.ts`, `apps/api/src/account.ts`, `apps/api/src/clerk-webhook.controller.ts`, `apps/api/src/admin-courses.controller.ts`
- reached by: P1, P2, P5, P6
- input: profile fields, access changes, course trees, webhook bodies and signature headers
- invariants:
  - I21 A user's profile update cannot change role, access level or email. Enforced: `apps/api/src/users.controller.ts` `Profile`.
  - I22 Only a steward can list users or change access, no steward can change their own role, and an address in `ADMIN_EMAILS` cannot be demoted. Enforced: `apps/api/src/users.controller.ts` `list`, `setAccess`.
  - I23 Every admin course route checks for the steward role first. Enforced: `apps/api/src/admin-courses.controller.ts` `assertAdmin`.
  - I24 Webhook events act only after the signature over the raw body is verified. Enforced: `apps/api/src/clerk-webhook.controller.ts` `receive`.
  - I25 Deleting an account removes the member's personal records, and their files that no course uses. Enforced: `apps/api/src/account.ts` `purgeUser`.
- sinks: role changes, bulk personal data, account deletion

### S6 Uploads and media

- paths: `apps/api/src/uploads.controller.ts`, `apps/api/src/media.ts`
- reached by: P1 (reads), P3, P4, P5
- input: file bytes and names, object keys
- invariants:
  - I26 Only stewards, full-access learners and course authors can upload. Enforced: `apps/api/src/uploads.controller.ts` `CanUpload`.
  - I27 Uploads are limited to 20 an hour per account, 500 MB a file and, except for stewards, 5 GB in total. Enforced: `apps/api/src/uploads.controller.ts` `upload`.
  - I28 Files are stored only as a type in `EXT`, under a key that the server generates. Enforced: `apps/api/src/uploads.controller.ts` `upload`.
  - I52 Only a steward can delete an uploaded file directly. Enforced: `apps/api/src/uploads.controller.ts` `remove`.
  - I53 Covers, audio and lesson images come from this site or its media host, and videos also from YouTube or Vimeo. Enforced: `apps/api/src/media.ts` `assertMedia`, `safeMedia`; `apps/web/src/lib/site-media.js` `isSiteImage`.
- sinks: R2 writes, files served from the web origin

### S7 Web and mobile clients

- paths: `apps/web/src/**`, `apps/web/next.config.mjs`, `apps/mobile/src/**`, `apps/mobile/app.json`
- reached by: P1, P2, P3, P4
- input: author content (Markdown, video, audio and toolkit links, cover images), names, posts, URL parameters
- invariants:
  - I29 Lesson Markdown is rendered by `react-markdown`, without raw HTML. Enforced: `apps/web/src/components/learn/RichContent.jsx` `RichContent`.
  - I30 Toolkit and audio-track links saved through the API are web addresses or site paths; audio must also meet I53. Enforced: `apps/api/src/entities.controller.ts` `cleanLesson`.
  - I31 Pages cannot be framed by other sites. Enforced: `apps/web/next.config.mjs` `headers`.
  - I32 Pages under `(protected)` require a signed-in session; the API still enforces every permission. Enforced: `apps/web/src/app/(protected)/layout.jsx` `ProtectedLayout`.
  - I54 Data cached for one account is not shown to the next one on the same device. Enforced: `apps/web/src/app/providers.jsx`; `apps/mobile/src/app/_layout.tsx` `AccountCache`.
- sinks: links, iframes, media elements, redirects, PDF generation, session token storage

### S8 Contact form

- paths: `apps/api/src/contact.controller.ts`
- reached by: P1
- input: name, email, topic, role, message
- invariants:
  - I33 Submissions are limited to 5 an hour per caller. Enforced: `apps/api/src/contact.controller.ts` `create`.
  - I34 Contact emails go only to the team inbox. Enforced: `apps/api/src/contact.controller.ts` `create`.
  - I35 Messages are deleted after 12 months. Enforced: `apps/api/src/contact.controller.ts` `onApplicationBootstrap`.
- sinks: database rows, email to the team

### S9 Build, CI and deployment

- paths: `.github/workflows/*.yml`, `apps/api/Dockerfile`, `.dockerignore`, `fly.toml`, `lefthook.yml`, `pnpm-workspace.yaml`, `package.json`, `renovate.json`
- reached by: P7, and anyone who can open a pull request
- input: pull request code, dependency versions
- invariants:
  - I36 Only allowlisted files enter the API build context; `apps/api/.env` does not. Enforced: `.dockerignore`.
  - I37 Dependency install scripts run only when listed. Enforced: `pnpm-workspace.yaml` `allowBuilds`.
  - I55 Quiz questions for the starter courses are not in the repository or the API image. Earlier commits still hold the old ones. Enforced: `.gitignore`, `.dockerignore`.
  - I38 CI scans the git history for secrets with a checksum-verified tool. Enforced: `.github/workflows/ci.yml`.
- sinks: production image, database migrations

## Global invariants

- G1 Authorization is decided in the API, never by the web or mobile client. Enforced: `apps/api/src/auth.ts` `SignedIn`, `isAdmin`; `apps/api/src/entities.controller.ts` `RULES`.
- G2 A course is visible only when it is published and in scope for the reader, or the reader owns it or is a steward. Enforced: `apps/api/src/entities.controller.ts` `courseRead`.
