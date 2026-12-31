import { BadRequestException, Logger } from '@nestjs/common';
import type { StorageDisk } from '@nestjs/storage';
import { sql } from 'drizzle-orm';
import * as s from './db/schema.js';
import type { AudioTrack } from './db/schema.js';

const log = new Logger('Media');
const SITE = 'https://site.invalid';
const VIDEO_HOSTS = /^((www|m)\.)?(youtube\.com|youtu\.be|vimeo\.com)$|^player\.vimeo\.com$/;

// Parsed the way a browser does, so `//host`, `/\host` and embedded tabs count as another site.
const parse = (url: string) => (URL.canParse(url, SITE) ? new URL(url, SITE) : null);

/** A path on this site, or a file on the web origin or the configured media host. */
export function isSiteMedia(url: string): boolean {
  const { WEB_ORIGIN = 'http://localhost:3000', MEDIA_URL } = process.env;
  const allowed = [SITE, ...WEB_ORIGIN.split(','), MEDIA_URL ?? ''].flatMap(
    (o) => parse(o.trim())?.origin ?? [],
  );
  const origin = parse(url)?.origin;
  return !!origin && origin !== 'null' && allowed.includes(origin);
}
const isVideo = (url: string) => {
  const u = parse(url);
  return isSiteMedia(url) || (!!u && /^https?:$/.test(u.protocol) && VIDEO_HOSTS.test(u.hostname));
};

type MediaRow = {
  cover_image?: unknown;
  video_url?: unknown;
  audio_url?: unknown;
  audio_tracks?: unknown;
  content?: unknown;
};
const RULES = {
  cover_image: [isSiteMedia, 'The cover must be an uploaded image'],
  video_url: [isVideo, 'The video must be a YouTube or Vimeo link, or an uploaded file'],
  audio_url: [isSiteMedia, 'The audio must be an uploaded file'],
} as const;

/**
 * Refuses media from other sites, which would see the address of every learner who opens the page and could change
 * the file after review.
 */
export function assertMedia(row: MediaRow) {
  for (const [field, [ok, message]] of Object.entries(RULES)) {
    const url = row[field as keyof typeof RULES];
    if (url && !(typeof url === 'string' && ok(url))) throw new BadRequestException(message);
  }
  // Catches the usual form early. RichContent in the web app is what decides which images are shown.
  if (typeof row.content === 'string')
    for (const [, url] of row.content.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/g))
      if (!isSiteMedia(url)) throw new BadRequestException(`Images from other sites can't be used: ${url}`);
}

/** Leaves out media saved before assertMedia existed, so neither the web nor the mobile app loads it. */
export function safeMedia<T extends object>(row: T): T {
  const safe = { ...row } as T & MediaRow;
  for (const [field, [ok]] of Object.entries(RULES)) {
    const url = safe[field as keyof typeof RULES];
    if (typeof url === 'string' && url && !ok(url)) Object.assign(safe, { [field]: null });
  }
  if (Array.isArray(safe.audio_tracks))
    safe.audio_tracks = (safe.audio_tracks as AudioTrack[]).filter((t) => isSiteMedia(t.url));
  return safe;
}

/** `<uploader id>-<random id>.<ext>`, as made by UploadsController. */
export const UPLOAD_KEY = /[0-9a-f-]{36}-[0-9a-f-]{36}\.[a-z0-9]+/g;
export const uploadKeys = (...rows: unknown[]) => [...new Set(JSON.stringify(rows).match(UPLOAD_KEY) ?? [])];

/** The keys that no course or lesson mentions, in any column. */
export async function unusedKeys(
  db: { execute: (q: any) => Promise<any> },
  keys: string[],
): Promise<string[]> {
  if (!keys.length) return [];
  // ponytail: scans every course and lesson; keep a table of uses if the catalogue grows to many thousands.
  const { rows } = await db.execute(sql`
    select key from jsonb_array_elements_text(${JSON.stringify(keys)}::jsonb) as key
    where not exists (select 1 from ${s.lessons} l where strpos(l::text, key) > 0)
      and not exists (select 1 from ${s.courses} c where strpos(c::text, key) > 0)`);
  return rows.map((r: { key: string }) => r.key);
}

/**
 * After a course is deleted: removes its uploaded files unless something else uses them. `onlyFrom` limits this to one
 * uploader, so an author can't delete someone else's file by naming it in a course.
 */
export async function deleteCourseFiles(
  db: { execute: (q: any) => Promise<any> },
  disk: StorageDisk,
  keys: string[],
  onlyFrom?: string,
) {
  const gone = await unusedKeys(
    db,
    keys.filter((k) => !onlyFrom || k.startsWith(`${onlyFrom}-`)),
  );
  if (!gone.length) return;
  // The course is already gone, so a storage failure is logged for a steward to clean up, not returned.
  await disk.delete(gone).catch((e) => log.error(`Could not delete ${gone.join(', ')}: ${e}`));
}
