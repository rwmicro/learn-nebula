import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Hono } from "hono";

// What /admin needs the owner to look at: new published comments, webhook
// lines, ignored questions, accounts to check.

// env.ts reads process.env once at import: set it before loading anything.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "admin-attention-"));
process.env.DB_PATH = path.join(tmp, "comments.db");
process.env.COMMENTS_ADMIN_TOKEN = "secret-token";
process.env.COMMENT_WEBHOOK_URL = "https://ntfy.example/topic";
process.env.TURNSTILE_SECRET_KEY = "ts-secret";
process.env.PUBLIC_URL = "https://garden.example";

let app: Hono;
let db: typeof import("./db");
const lines: string[] = [];

beforeAll(async () => {
  const { Hono } = await import("hono");
  db = await import("./db");
  app = new Hono();
  app.route("/api/admin", (await import("./routes/admin")).adminRoute);
  app.route("/api/comments", (await import("./routes/comments")).commentsRoute);
  app.route("/api/questions", (await import("./routes/questions")).questionsRoute);
  app.route("/api/report", (await import("./routes/feedback")).reportRoute);
});

beforeEach(() => {
  lines.length = 0;
  vi.stubGlobal("fetch", async (url: unknown, init?: RequestInit) => {
    if (String(url) === process.env.COMMENT_WEBHOOK_URL) {
      lines.push(String(init?.body));
      return new Response("ok");
    }
    return Response.json({ success: true }); // Turnstile
  });
});

const AUTH = { authorization: "Bearer secret-token" };
const send = (url: string, method: string, body: unknown, headers: Record<string, string> = AUTH) =>
  app.request(url, { method, headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
const read = async (url: string) => (await app.request(url, { headers: AUTH })).json();

describe("new comments", () => {
  it("pings the owner for a published comment and counts it until seen", async () => {
    const r = await send("/api/comments", "POST", { slug: "notes/a", name: "Lou", body: "Bravo", turnstileToken: "t" }, {});
    expect(await r.json()).toMatchObject({ status: "approved" });
    expect(lines).toEqual(["Nouveau commentaire publié sur notes/a — Lou : « Bravo »"]);

    const fresh = await read("/api/admin/new-comments");
    expect(fresh.count).toBe(1);
    db.insertComment("notes/a", null, "Arrivé entre-temps", "approved");
    expect((await send("/api/admin/comments/seen", "POST", { upTo: fresh.latest })).status).toBe(200);
    expect((await read("/api/admin/new-comments")).count).toBe(1);
    expect((await send("/api/admin/comments/seen", "POST", { upTo: "x" })).status).toBe(400);
  });

  it("counts neither what the owner approved nor what they answered", async () => {
    const { latest } = await read("/api/admin/new-comments");
    await send(`/api/admin/comments/${latest}/reply`, "POST", { body: "Merci" });
    db.insertComment("notes/b", null, "En attente", "pending");
    await send("/api/comments", "PATCH", { id: db.pending()[0].id, action: "approve" });
    expect((await read("/api/admin/new-comments")).count).toBe(0);
  });

  it("does not turn the comments of an older database into new ones", async () => {
    const Database = (await import("better-sqlite3")).default;
    const file = path.join(tmp, "old.db");
    const old = new Database(file);
    old.exec("CREATE TABLE comments (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL, name TEXT, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL)");
    old.exec("INSERT INTO comments (slug, body, status, created_at) VALUES ('a', 'vieux', 'approved', 1)");
    old.close();
    vi.resetModules();
    const before = process.env.DB_PATH;
    process.env.DB_PATH = file;
    const fresh = await import("./db");
    expect(fresh.newComments().count).toBe(0);
    process.env.DB_PATH = before;
  });

  it("pings the owner for a reported passage", async () => {
    const r = await send("/api/report", "POST", { slug: "notes/a", passage: "signé en 1871", remark: "1870 ?" }, {
      origin: "https://garden.example",
    });
    expect(r.status).toBe(204);
    expect(lines).toEqual(["Passage signalé sur notes/a — « signé en 1871 » : 1870 ?"]);
  });
});

describe("weak questions", () => {
  it("ignores one for good, however it is spelled, and restores it", async () => {
    const weak = { hits: 0, topScore: null };
    db.logQuestion("Test ?", null, "fr", weak);
    db.logQuestion("Kirghizistan", null, "fr", weak);
    expect((await send("/api/questions", "PATCH", { key: "test", ignored: true }, {})).status).toBe(401);
    await send("/api/questions", "PATCH", { key: "test", ignored: true });
    db.logQuestion("test", null, "fr", weak);
    let d = await read("/api/questions");
    expect(d.weak.map((g: { key: string }) => g.key)).toEqual(["kirghizistan"]);
    expect(d.weakIgnored.map((g: { key: string }) => g.key)).toEqual(["test"]);
    await send("/api/questions", "PATCH", { key: "test", ignored: false });
    d = await read("/api/questions");
    expect(d.weak).toHaveLength(2);
    expect((await send("/api/questions", "PATCH", { key: "", ignored: true })).status).toBe(400);
  });
});

describe("accounts to check", () => {
  const account = async (id: number) =>
    (await read("/api/admin/accounts")).list.find((a: { id: number }) => a.id === id);
  const user = async (email: string, rows: [string, string, number, number][]) => {
    const { upsertUser } = await import("./account-store");
    const d = db.database();
    const id = upsertUser(d, email).id;
    const ins = d.prepare("INSERT INTO coin_events (user_id, day, kind, ref, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)");
    for (const [kind, ref, amount, ago] of rows) ins.run(id, "2026-01-02", kind, ref, amount, Date.now() - ago);
    return id;
  };

  it("shows the gains by day and kind, and clears the flag without touching coins", async () => {
    const id = await user("a@example.fr", [["review", "a", 100, 5000], ["review", "b", 100, 4000], ["read", "c", 5, 3000]]);
    const d = await read(`/api/admin/accounts/${id}`);
    expect(d).toMatchObject({ coins: 205, unchecked24h: 205, checkedAt: null });
    expect(d.gains.find((g: { kind: string }) => g.kind === "review")).toMatchObject({ n: 2, amount: 200 });
    await send(`/api/admin/accounts/${id}/check`, "POST", {});
    expect(await account(id)).toMatchObject({ coins: 205, coins24h: 205, unchecked24h: 0 });
  });

  it("takes back the flagged coins, never more than the balance", async () => {
    const id = await user("b@example.fr", [["review", "a", 200, 5000], ["purchase", "hat", -150, 4000]]);
    expect(await (await send(`/api/admin/accounts/${id}/check`, "POST", { withdraw: true })).json()).toMatchObject({ taken: 50 });
    expect(await account(id)).toMatchObject({ coins: 0, unchecked24h: 0 });
    // A second press takes nothing.
    expect(await (await send(`/api/admin/accounts/${id}/check`, "POST", { withdraw: true })).json()).toMatchObject({ taken: 0 });
  });

  it("needs the admin gate, and an account", async () => {
    expect((await app.request("/api/admin/accounts/1")).status).toBe(401);
    expect((await read("/api/admin/accounts/9999")).error).toBeTruthy();
    expect((await send("/api/admin/accounts/9999/check", "POST", {})).status).toBe(404);
  });
});
