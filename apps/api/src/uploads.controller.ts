import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  type CanActivate,
  Controller,
  Delete,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  Get,
  HttpCode,
  NotFoundException,
  Optional,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-node';
import { S3Disk, serveFile, StorageDisk, uploadToDisk, type StoredUpload } from '@nestjs/storage';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Throttle } from '@nestjs/throttler';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { isAdmin, SignedIn } from './auth.js';
import { courses, type User } from './db/schema.js';
import { UPLOAD_KEY } from './media.js';

const EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'application/pdf': 'pdf',
};

function detectMedia(bytes: Buffer) {
  if (bytes.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = bytes.subarray(8, 12).toString('latin1');
    return brand === 'qt  ' ? 'video/quicktime' : brand === 'M4A ' ? 'audio/mp4' : 'video/mp4';
  }
  if (bytes.readUInt32BE(0) === 0x1a45dfa3) return 'video/webm';
  if (bytes.subarray(0, 4).toString('latin1') === 'OggS') return 'audio/ogg';
  // MP3: an ID3 tag, or straight into an MPEG audio frame sync.
  if (bytes.subarray(0, 3).toString('latin1') === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0))
    return 'audio/mpeg';
  return undefined;
}

// Cloudflare R2 (S3-compatible). Set MEDIA_URL to the bucket's public custom domain so video is
// served straight from R2; otherwise files are proxied through GET /api/uploads/:key on the web origin.
export function mediaDisk() {
  const env = process.env;
  const origin = (env.WEB_ORIGIN ?? 'http://localhost:3000').split(',')[0].trim();
  return new S3Disk({
    bucket: env.R2_BUCKET!,
    endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    region: 'auto',
    credentials: { accessKeyId: env.R2_ACCESS_KEY_ID!, secretAccessKey: env.R2_SECRET_ACCESS_KEY! },
    publicUrl: env.MEDIA_URL?.replace(/\/$/, '') || `${origin}/api/uploads`,
  });
}

// Pages load many files, and the web app's visitors all arrive from its few addresses (see PROXY_SECRET, which /media
// requests don't carry).
const MEDIA_LIMIT = { default: { limit: 3000, ttl: 60_000 } };
// Room for a few video courses. Files a lesson no longer uses still count until a steward deletes them.
const QUOTA_BYTES = 5 * 1024 ** 3;

/** Only stewards, full-access learners and course authors may upload; checked before the file is streamed to storage. */
@Injectable()
class CanUpload implements CanActivate {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  async canActivate(ctx: ExecutionContext) {
    const user: User | null = ctx.switchToHttp().getRequest().user ?? null;
    if (!user) throw new UnauthorizedException('Sign in required');
    if (isAdmin(user) || user.access_level === 'full') return true;
    if (await this.db.$count(courses, eq(courses.created_by_id, user.id))) return true;
    throw new ForbiddenException('Uploading is for course authors. Paste a YouTube or Vimeo link instead.');
  }
}

@Controller('uploads')
export class UploadsController {
  constructor(
    private readonly disk: StorageDisk,
    @Optional() private readonly quota = QUOTA_BYTES,
  ) {}

  @Post()
  @UseGuards(CanUpload)
  @Throttle({ default: { limit: 20, ttl: 60 * 60 * 1000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: uploadToDisk({
        contentTypes: Object.keys(EXT),
        detectContentType: detectMedia,
        // The uploader's id prefixes the key so stray files can be traced and cleaned up.
        key: (file, req) => `${req.user.id}-${randomUUID()}.${EXT[file.contentType!]}`,
        // A day, not a year: a file a steward deletes should stop being served soon after.
        cacheControl: 'public, max-age=86400',
      }),
      limits: { fileSize: 500 * 1024 * 1024, files: 1 },
    }),
  )
  async upload(@SignedIn() user: User, @UploadedFile() file: StoredUpload | undefined) {
    if (!file) throw new BadRequestException('Attach the file as the "file" field');
    // Counted after the upload, so several at once can't each slip under the limit.
    if (!isAdmin(user) && (await this.stored(user)) > this.quota) {
      await this.disk.delete(file.key);
      throw new ForbiddenException('You have used all your upload space. Ask a steward to remove old files.');
    }
    return { file_url: this.disk.url(file.key) };
  }

  private async stored(user: User) {
    let bytes = 0;
    for await (const f of this.disk.listAll({ prefix: `${user.id}-` })) bytes += f.size;
    return bytes;
  }

  /** Takes down one uploaded file. Site images under media/ aren't uploads, so they can't be deleted here. */
  @Delete(':key')
  @HttpCode(204)
  async remove(@SignedIn() user: User, @Param('key') key: string) {
    if (!isAdmin(user)) throw new ForbiddenException('Stewards only');
    if (key.match(UPLOAD_KEY)?.[0] !== key) throw new NotFoundException();
    await this.disk.delete(key);
  }

  // Site images and video (logos, hero, course photos), stored under media/ in the bucket.
  @Get('media/*path')
  @Throttle(MEDIA_LIMIT)
  serveMedia(@Param('path') path: string | string[], @Req() req, @Res({ passthrough: true }) res) {
    const key = `media/${[path].flat().join('/')}`;
    return serveFile(this.disk, key, { req, res, disposition: 'inline' });
  }

  @Get(':key')
  @Throttle(MEDIA_LIMIT)
  serve(@Param('key') key: string, @Req() req, @Res({ passthrough: true }) res) {
    return serveFile(this.disk, key, { req, res, disposition: 'inline' });
  }
}
