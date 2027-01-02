// Self-hosted server: serves the static export (out/) and the three dynamic
// endpoints (/api/ask, /api/comments, /api/translate) that used to be Cloudflare
// Pages Functions. One long-lived Node process, one container.

import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { env, canGenerate } from "./env.ts";
import { adminVia } from "./auth.ts";
import { initDb } from "./db.ts";
import { initRag, ragState } from "./rag.ts";
import { staticReadable } from "./static-health.ts";
import { askRoute } from "./routes/ask.ts";
import { commentsRoute } from "./routes/comments.ts";
import { translateRoute } from "./routes/translate.ts";
import { relatedRoute } from "./routes/related.ts";
import { questionsRoute } from "./routes/questions.ts";
import { adminRoute } from "./routes/admin.ts";
import { clientErrorRoute, reportRoute } from "./routes/feedback.ts";
import { searchMissRoute } from "./routes/search-miss.ts";
import { searchRoute } from "./routes/search.ts";
import { authRoute } from "./routes/auth.ts";
import { meRoute, progressRoute, accountRoute, shopRoute } from "./routes/account.ts";
import { passkeyRoute } from "./routes/passkey.ts";
import { pushRoute } from "./routes/push.ts";
import { chessRoute } from "./routes/chess.ts";
import { startPushSender } from "./push-sender.ts";
import { createNodeWebSocket } from "@hono/node-ws";
import { roomRoute } from "./routes/room.ts";
import { buildCSP, SITE_URL } from "../lib/site.ts";
import { staticEntry, isFresh, cacheControlFor, trailingSlashTarget } from "./static-cache.ts";
import { loadLinkHeader } from "./early-hints.ts";

const app = new Hono();

// Security headers on every response. These used to ship via a Cloudflare
// Pages `_headers` file (removed with the rest of the CF config when this
// site moved to a self-hosted Node server — see CLAUDE.md) and were never
// re-added here, so the site has been running without them since. The <meta
// http-equiv="Content-Security-Policy"> in app/layout.tsx (lib/site.ts's
// buildCSP()) covers most of the policy for anyone who somehow gets the HTML
// without this server (there isn't a supported way to), but browsers ignore
// frame-ancestors/report-to in <meta> form — only a real header enforces
// those, hence this middleware sends the same policy again as one.
const csp = buildCSP();
app.use("*", async (c, next) => {
  await next();
  c.header("Content-Security-Policy", csp);
  c.header("X-Content-Type-Options", "nosniff");
  // Same origin only: the chat's « côte à côte » shows the page in a frame
  // beside it (lib/client/chat-dock.ts). No other site may frame this one.
  c.header("X-Frame-Options", "SAMEORIGIN");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  // Microphone for this origin only: pronunciation practice (/js/pronounce.js)
  // records in the browser, nothing is uploaded.
  c.header("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  // Skip on a non-HTTPS SITE_URL (e.g. a Tor .onion build, per lib/site.ts) —
  // HSTS pins the browser to HTTPS-only for this host, which would be wrong
  // for a deployment that's intentionally plain HTTP.
  if (SITE_URL.startsWith("https://")) {
    c.header("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }
});

// Public liveness: {ok:true} while the pages can be served, 503 {ok:false}
// once the static export can't be read (server/static-health.ts). The
// generation/RAG detail is operational information (it tells a stranger
// whether the paid assistant is live), so it is returned only to an
// authenticated admin — /admin's AssistantCard already sends the bearer token
// here.
app.get("/healthz", (c) => {
  const ok = staticReadable(env.staticDir);
  // adminVia only checks a token when one is sent (every miss counts toward
  // the per-IP lockout, and container healthchecks must not feed it).
  if (adminVia(c)) {
    c.header("cache-control", "no-store");
    return c.json({ ok, generate: canGenerate(), rag: ragState() }, ok ? 200 : 503);
  }
  return c.json({ ok }, ok ? 200 : 503);
});

// Dynamic API (must be matched before the static catch-all).
app.route("/api/ask", askRoute);
app.route("/api/comments", commentsRoute);
app.route("/api/translate", translateRoute);
app.route("/api/related", relatedRoute);
app.route("/api/questions", questionsRoute);
app.route("/api/admin", adminRoute);
app.route("/api/search-miss", searchMissRoute);
// ⌘K "Proches par le sens": embeddings-only nearest notes (no LLM).
app.route("/api/search", searchRoute);
// Readers' browsers → /admin: uncaught errors, and "Signaler une erreur".
app.route("/api/client-error", clientErrorRoute);
app.route("/api/report", reportRoute);
// Reader accounts: magic-link login, progress sync, coins, streaks, shop.
app.route("/api/auth", authRoute);
app.route("/api/me", meRoute);
app.route("/api/progress", progressRoute);
app.route("/api/account", accountRoute);
app.route("/api/shop", shopRoute);
// Passkeys beside the magic link; daily review reminders by Web Push.
app.route("/api/auth/passkey", passkeyRoute);
app.route("/api/push", pushRoute);
// Chess by correspondence (/echecs/#differe).
app.route("/api/chess", chessRoute);
// Two-player rooms (/duel/): WebRTC signalling over a WebSocket.
const nodeWs = createNodeWebSocket({ app });
app.route("/api/room", roomRoute(nodeWs));

// serveStatic sends no Cache-Control at all, so every response — HTML pages
// included — is subject to the browser's own heuristic caching (freshness ≈
// 10% of file age). That's what made rebuilt pages/JS intermittently keep
// showing old content regardless of the service worker: sw.js's own fetch()
// calls default to honouring that same HTTP cache (see public/sw.js's
// `cache: "no-store"` fix), and a browser with no active service worker at
// all (private mode, first load, disabled) had nothing else in front of it.
// What each path gets, and why, is in server/static-cache.ts.
app.use("*", async (c, next) => {
  await next();
  if (c.res.headers.has("Cache-Control")) return;
  const value = cacheControlFor(c.req.path, c.req.query("v") !== undefined, c.res.status);
  if (value) c.header("Cache-Control", value);
});

// Early Hints: Cloudflare turns the `Link` of an HTML response into a 103 it
// sends right away the next time, before the Pi answers (server/early-hints.ts).
const linkHeader = loadLinkHeader(env.staticDir);
app.use("*", async (c, next) => {
  await next();
  if (!linkHeader || c.req.method !== "GET") return;
  if (c.res.status !== 200 && c.res.status !== 404) return;
  if (!c.res.headers.get("Content-Type")?.startsWith("text/html")) return;
  c.header("Link", linkHeader);
});

// One URL per page: "/posts/note" (no slash) gets a 301 to "/posts/note/",
// the address the canonical link and the sitemap give, instead of the same
// page served twice (server/static-cache.ts). The query string goes along.
app.use("*", async (c, next) => {
  if (c.req.method !== "GET" && c.req.method !== "HEAD") return next();
  const target = trailingSlashTarget(env.staticDir, c.req.path);
  if (!target) return next();
  const q = new URL(c.req.url).search;
  return c.redirect(target + q, 301);
});

// Conditional requests. serveStatic sends Last-Modified but never reads the
// client's validators back, so every `no-cache` revalidation used to cost a
// full body. Answering 304 here — before serveStatic opens a read stream —
// keeps the response to its headers.
app.use("*", async (c, next) => {
  if (c.req.method !== "GET" && c.req.method !== "HEAD") return next();
  const entry = staticEntry(
    env.staticDir,
    c.req.path,
    c.req.header("Accept-Encoding") || "",
  );
  if (!entry) return next();

  if (isFresh(entry, c.req.header("If-None-Match"), c.req.header("If-Modified-Since"))) {
    c.header("ETag", entry.etag);
    c.header("Last-Modified", entry.mtime.toUTCString());
    if (entry.negotiated) c.header("Vary", "Accept-Encoding");
    return c.body(null, 304);
  }

  await next();
  c.header("ETag", entry.etag);
});

// /posts/ has no page of its own (each note is /posts/<path>/): send the
// reader who types it to the list of notes.
app.get("/posts", (c) => c.redirect("/notes/", 301));
app.get("/posts/", (c) => c.redirect("/notes/", 301));
// /explorer/ (the old phone tab) is a static meta-refresh page: answered
// here instead, the reader never sees its half-built chrome (raw
// "tabbar.home" labels) before the refresh.
app.get("/explorer", (c) => c.redirect("/notes/", 301));
app.get("/explorer/", (c) => c.redirect("/notes/", 301));
// /disciplines/ has no index either (each one is /disciplines/<slug>/): the
// list of disciplines is /themes/. It answered the 404 page, with a React
// hydration error (#418) on top.
app.get("/disciplines", (c) => c.redirect("/themes/", 301));
app.get("/disciplines/", (c) => c.redirect("/themes/", 301));

// Static export. trailingSlash:true means URLs are "/foo/" → out/foo/index.html,
// which serveStatic maps automatically.
//
// `precompressed` makes it prefer the .br/.gz that scripts/precompress.mjs
// wrote next to each file at build time. Those were added for an nginx serving
// out/ directly with `brotli_static`; in the deployment that actually ships,
// nginx is a reverse proxy with no view of the filesystem, so without this the
// pre-built brotli was never reaching anyone.
app.get("*", serveStatic({ root: env.staticDir, precompressed: true }));

// Custom 404 (Next emits out/404.html).
let cached404: string | null = null;
app.notFound((c) => {
  if (cached404 === null) {
    try {
      cached404 = fs.readFileSync(path.join(env.staticDir, "404.html"), "utf8");
    } catch {
      cached404 = "<!doctype html><title>404</title><h1>404 — introuvable</h1>";
    }
  }
  return c.html(cached404, 404);
});

// --- startup ---------------------------------------------------------------
initDb();
initRag(); // embeds in the background; retrieval turns on once ready
startPushSender(); // no-op unless VAPID_* are set

if (!canGenerate()) {
  console.warn(
    "server: no LLM backend (set ANTHROPIC_API_KEY or LLM_BASE_URL) — /api/ask and /api/translate return 503.",
  );
}

const server = serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.log(`server: listening on http://0.0.0.0:${info.port} (static: ${env.staticDir})`);
});
nodeWs.injectWebSocket(server);
