// Server-only reads of public data for metadata, the sitemap and robots. Never throws: SEO extras
// must not break a page or the build when the API is unreachable.
import { headers } from "next/headers";

const API_URL = process.env.API_URL || "http://localhost:8000";
export const SITE_URL = process.env.SITE_URL || "http://localhost:3000";

async function get(path, options = { next: { revalidate: 3600 } }) {
  try {
    const res = await fetch(`${API_URL}/api${path}`, options);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// Not cached, so a course that is unpublished or deleted stops appearing in link previews at once.
export async function getPublicCourse(id) {
  const visitor = await headers();
  return get(`/entities/Course/${encodeURIComponent(id)}`, {
    cache: "no-store",
    // Counted against the visitor's rate limit, as in proxy.js, not against this server's address.
    headers: {
      "x-client-ip": visitor.get("x-real-ip") ?? "",
      "x-proxy-secret": process.env.PROXY_SECRET ?? "",
    },
  });
}

export async function getPublishedCourses() {
  const q = encodeURIComponent(JSON.stringify({ status: "published" }));
  return (await get(`/entities/Course?q=${q}&limit=500`))?.items ?? [];
}
