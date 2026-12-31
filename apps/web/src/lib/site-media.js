const SITE = "https://site.invalid";

/** True for a path on this site, or a file on its own origin or the media host. Any other image would tell a stranger who is reading. */
export function isSiteImage(src) {
  if (typeof src !== "string" || !URL.canParse(src, SITE)) return false;
  // Resolved the way the browser will, so `//host` and `/\host` count as another site.
  const { origin } = new URL(src, SITE);
  const media = process.env.NEXT_PUBLIC_MEDIA_URL;
  return (
    origin !== "null" &&
    [SITE, globalThis.location?.origin, media && URL.canParse(media) && new URL(media).origin].includes(
      origin,
    )
  );
}
