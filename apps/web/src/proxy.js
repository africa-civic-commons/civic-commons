import { NextResponse } from "next/server";
import { clerkMiddleware } from "@clerk/nextjs/server";

// Requests passed on to the API carry the visitor's address, which it uses for rate limits, and the secret that
// proves this app wrote it. Both are always set here, so a value sent by the browser never gets through.
export default clerkMiddleware((_auth, req) => {
  if (!req.nextUrl.pathname.startsWith("/api/")) return;
  const headers = new Headers(req.headers);
  // Vercel overwrites these with the real address.
  headers.set("x-client-ip", req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for") ?? "");
  headers.set("x-proxy-secret", process.env.PROXY_SECRET ?? "");
  return NextResponse.next({ request: { headers } });
});

export const config = {
  // POST /api/uploads is left out, so files of up to 500 MB are not handed to this function.
  matcher: [
    "/((?!_next|api/uploads$|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest|mp4)).*)",
    "/(api(?!/uploads$)|trpc)(.*)",
    "/__clerk/(.*)",
  ],
};
