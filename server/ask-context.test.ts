import { describe, expect, it, vi } from "vitest";

// /api/ask/context and its neighbours without a model behind: what a wrong
// body gets, and the guard (nothing paid: no cooldown between questions).
vi.mock("./db.ts", () => ({ logQuestion: () => {}, cachedTranslation: () => null, storeTranslation: () => {} }));
vi.mock("./rag.ts", async (orig) => ({
  ...(await orig<typeof import("./rag.ts")>()),
  search: async () => [],
}));
process.env.LLM_BASE_URL = "http://localhost:9/v1";
const { askRoute } = await import("./routes/ask.ts");

const post = (path: string, body: string, ip: string) =>
  askRoute.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": ip, "x-forwarded-for": ip },
    body,
  });

describe("POST /api/ask/context", () => {
  it("answers 400, not 500, to a body of the wrong shape", async () => {
    for (const body of ["null", "5", "[]", "{", '{"question":123}', '{"selection":{}}'])
      expect((await post("/context", body, "10.0.0.1")).status, body).toBe(400);
    expect((await post("/explain", "null", "10.0.0.1")).status).toBe(400);
  });
  it("takes a second question at once, and stops a flood", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 21; i++) codes.push((await post("/context", '{"question":"q"}', "10.0.0.2")).status);
    expect(codes.slice(0, 20).every((c) => c === 200)).toBe(true);
    expect(codes[20]).toBe(429);
  });
  it("words an empty question about a passage in the reader's language", async () => {
    const r = await post("/context", '{"selection":"x","locale":"ar"}', "10.0.0.3");
    expect(((await r.json()) as { user: string }).user).toContain("اشرح هذا المقطع.");
  });
});
