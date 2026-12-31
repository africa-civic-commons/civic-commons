import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { isSiteImage } from "../src/lib/site-media.js";

// Next adds file extensions that Node needs spelled out, and Clerk's wrapper is replaced by the handler inside it.
const clerk = "data:text/javascript,export const clerkMiddleware = (handler) => (req) => handler(null, req)";
registerHooks({
  resolve: (name, context, next) =>
    next(name === "@clerk/nextjs/server" ? clerk : /^next\/\w+$/.test(name) ? `${name}.js` : name, context),
});
const { default: proxy, config } = await import("../src/proxy.js");
const { default: testing } = await import("next/experimental/testing/server.js");
const { NextRequest } = await import("next/server.js");

test("every API path goes through the proxy except the upload itself", () => {
  const runs = (url) => testing.unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });
  assert.equal(runs("/api/uploads"), false);
  for (const url of ["/api/uploads/x.png", "/api/uploads2", "/api/contact", "/api/verify/a.png", "/login"])
    assert.equal(runs(url), true, url);
});

test("the API is told the address Vercel saw, never one the browser sent", () => {
  process.env.PROXY_SECRET = "s3cret";
  const req = new NextRequest("https://example.org/api/contact", {
    headers: { "x-client-ip": "6.6.6.6", "x-proxy-secret": "guess", "x-real-ip": "1.2.3.4" },
  });
  const { headers } = proxy(req);
  assert.equal(headers.get("x-middleware-request-x-client-ip"), "1.2.3.4");
  assert.equal(headers.get("x-middleware-request-x-proxy-secret"), "s3cret");
});

test("lesson images come only from this site or its media host", () => {
  process.env.NEXT_PUBLIC_MEDIA_URL = "https://media.example.org/files";
  for (const ok of ["/media/a.png", "/api/uploads/x.png", "https://media.example.org/a.png"])
    assert.equal(isSiteImage(ok), true, ok);
  for (const bad of [
    "https://evil.example/a.png",
    "//evil.example/a.png",
    "/\\evil.example/a.png",
    "data:image/png;base64,AA",
    "https://media.example.org.evil.example/a",
    undefined,
  ])
    assert.equal(isSiteImage(bad), false, String(bad));
});
