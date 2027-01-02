// The garden chat (components/chat/GardenChat.tsx) in a real page, with a
// fake Gemini Nano and a stubbed /api/ask/context: no model and no server in
// CI. Prompts, parsing and history rules are unit-tested (lib/ask-prompts,
// lib/chat-history, lib/chat-tools); this checks what only the page can:
// asking, the streamed answer and its source pastille, the conversation
// kept, "Mes questions", resuming, deleting, the settings, and the offer to
// download a model when the browser has none.
import { test, expect } from "@playwright/test";

/** A LanguageModel that answers « Réponse à : <question> [1] » in two chunks.
 *  window.__lm.calls holds every prompt. */
function fakeNano() {
  const lm = (window.__lm = { calls: [] });
  const session = () => ({
    clone: async () => session(),
    destroy() {},
    async *promptStreaming(text) {
      lm.calls.push(text);
      const q = (text.match(/QUESTION\s*:?\s*(.+)/i) || [, "?"])[1].trim().slice(0, 40);
      yield "Réponse à : ";
      yield `${q} [1]`;
    },
    async prompt(text) {
      lm.calls.push(text);
      return "Réponse.";
    },
  });
  self.LanguageModel = {
    availability: async () => "available",
    create: async () => session(),
  };
}

const CONTEXT = {
  system: "Tu es le jardinier.",
  user: "QUESTION : Qu'est-ce que la sémiologie ?",
  sources: [
    {
      url: "/posts/exemple/",
      title: "Sémiologie",
      crumb: "Sémiologie › Définition",
      excerpt: "La sémiologie étudie les signes.",
    },
  ],
};

/** The chat mounts after hydration: wait for the page to settle before
 *  sending it events. */
const home = async (page) => {
  // An event sent before the page is hydrated is lost, and on a busy machine
  // the network goes quiet first: wait for the chat to listen.
  await page.addInitScript(() => {
    const add = window.addEventListener;
    window.addEventListener = function (type, ...rest) {
      if (type === "gk:ai-engine") window.chatListens = true;
      return add.call(this, type, ...rest);
    };
  });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(() => window.chatListens, null, { timeout: 15000 });
};

const ask = (page, question) =>
  page.evaluate((q) => window.dispatchEvent(new CustomEvent("gk:chat-ask", { detail: { question: q } })), question);

test.describe("Garden chat", () => {
  test.skip(({ isMobile }) => isMobile, "desktop panel; the phone layout shares the same code");

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(fakeNano);
    await page.route("**/api/ask/context", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(CONTEXT) }),
    );
    await home(page);
  });

  test("answers on the device, with its source, and keeps the conversation", async ({ page }) => {
    await ask(page, "Qu'est-ce que la sémiologie ?");
    await expect(page.locator(".gc")).toContainText("Qu'est-ce que la sémiologie ?");
    await expect(page.locator(".gc")).toContainText("Réponse à :", { timeout: 15000 });
    expect(await page.evaluate(() => window.__lm.calls.length)).toBeGreaterThan(0);
    // « [1] » became a source pastille.
    await expect(page.locator(".gc [data-cite], .gc .gc-cite").first()).toBeVisible();
    // Kept in this browser.
    await expect
      .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("gkChats") || "[]").length))
      .toBe(1);
  });

  test("lists, resumes and deletes conversations in « Mes questions »", async ({ page }) => {
    await ask(page, "Première question");
    await expect(page.locator(".gc")).toContainText("Réponse à :", { timeout: 15000 });
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent("gk:chat-ask", { detail: { view: "history" } })),
    );
    const row = page.locator(".gc-nb-q").filter({ hasText: "Première question" });
    await expect(row).toBeVisible();
    // Resume: the conversation is back in the chat.
    await row.locator("button").first().click();
    await expect(page.locator(".gc")).toContainText("Réponse à :");
    // Delete from the history.
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent("gk:chat-ask", { detail: { view: "history" } })),
    );
    await page.locator(".gc-nb-q").filter({ hasText: "Première question" }).locator(".gc-del").click();
    await expect(page.locator(".gc-nb-q")).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("gkChats") || "[]").length))
      .toBe(0);
  });

  test("opens the settings from the history", async ({ page }) => {
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent("gk:chat-ask", { detail: { view: "history" } })),
    );
    await page.locator(".gc .gc-top .gc-ib").last().click();
    await expect(page.locator(".gc .gc-set")).toBeVisible();
    await expect(page.locator(".gc .gc-set [role=switch]")).toBeVisible();
    await page.locator(".gc .gc-top .gc-ib").first().click();
    await expect(page.locator(".gc h2.gc-big")).toBeVisible();
  });
});

test.describe("Garden chat, no model in the browser", () => {
  test.skip(({ isMobile }) => isMobile, "desktop panel");

  test("offers to download one", async ({ page }) => {
    await page.addInitScript(() => {
      delete self.LanguageModel;
      // A GPU good enough for the downloadable model.
      Object.defineProperty(navigator, "gpu", {
        configurable: true,
        value: { requestAdapter: async () => ({ features: new Set(), limits: {} }) },
      });
    });
    await home(page);
    await page.evaluate(() => window.dispatchEvent(new Event("gk:pin-chat")));
    await expect(page.locator(".gc .gc-dl, .gc-sheet").first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe("Garden chat, the reader's own provider", () => {
  test.skip(({ isMobile }) => isMobile, "desktop panel");

  /** A fake Ollama: /v1/models and a streamed /v1/chat/completions. */
  const fakeOllama = async (page, calls) => {
    await page.route("http://localhost:11434/v1/models", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ data: [{ id: "llama3.2" }, { id: "qwen3:8b" }] }),
      }),
    );
    await page.route("http://localhost:11434/v1/chat/completions", (route) => {
      calls.push(JSON.parse(route.request().postData() || "{}"));
      const chunks = ["<think>hmm</think>Réponse ", "d'Ollama [1]"];
      route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        headers: { "access-control-allow-origin": "*" },
        body:
          chunks.map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`).join("") +
          "data: [DONE]\n\n",
      });
    });
  };

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      delete self.LanguageModel;
    });
    await page.route("**/api/ask/context", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(CONTEXT) }),
    );
  });

  test("answers with the saved provider, and names it", async ({ page }) => {
    const calls = [];
    await fakeOllama(page, calls);
    await page.addInitScript(() =>
      localStorage.setItem(
        "gk-ai-provider",
        JSON.stringify({ preset: "ollama", baseUrl: "http://localhost:11434/v1", model: "llama3.2" }),
      ),
    );
    await home(page);
    await ask(page, "Qu'est-ce que la sémiologie ?");
    await expect(page.locator(".gc")).toContainText("Réponse d'Ollama", { timeout: 15000 });
    // The thinking is never shown; the badge names the model and its server.
    await expect(page.locator(".gc")).not.toContainText("hmm");
    await expect(page.locator(".gc .gc-badge-prov")).toContainText("llama3.2 · Ollama");
    expect(calls[0].model).toBe("llama3.2");
    expect(calls[0].messages[0]).toEqual({ role: "system", content: CONTEXT.system });
  });

  test("is set up in the settings: test, pick a model, save", async ({ page }) => {
    const calls = [];
    await fakeOllama(page, calls);
    await home(page);
    // No model in this browser: the sheet offers the reader's own.
    await page.evaluate(() => window.dispatchEvent(new Event("gk:pin-chat")));
    await page.locator(".gc-sheet .gc-btn.sec").last().click();
    await page.locator(".gc .gc-set .gc-btn-fit").first().click();
    await expect(page.locator(".gc .gc-prov select")).toHaveValue("ollama");
    await expect(page.locator(".gc .gc-prov code")).toContainText("OLLAMA_ORIGINS=");
    await page.locator(".gc .gc-prov .gc-field-row .gc-btn").click();
    await expect(page.locator(".gc .gc-prov .gc-field-ok")).toBeVisible();
    await page.locator(".gc .gc-prov .gc-btn.pri").click();
    await expect(page.locator(".gc .gc-set")).toContainText("llama3.2 · Ollama");
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("gk-ai-provider") || "null"));
    expect(saved).toEqual({ preset: "ollama", baseUrl: "http://localhost:11434/v1", model: "llama3.2" });
  });
});

test.describe("Garden chat, when things don't go straight", () => {
  // The service worker would fetch the model's worker itself, past page.route().
  test.use({ serviceWorkers: "block" });
  test.skip(({ isMobile }) => isMobile, "desktop panel; the phone layout shares the same code");

  /** A Nano slow enough to be interrupted. */
  function slowNano() {
    const session = () => ({
      clone: async () => session(),
      destroy() {},
      async *promptStreaming(_text, { signal } = {}) {
        for (let i = 0; i < 60; i++) {
          await new Promise((r) => setTimeout(r, 50));
          if (signal?.aborted) throw new DOMException("stopped", "AbortError");
          yield `morceau ${i}, `;
        }
      },
    });
    self.LanguageModel = { availability: async () => "available", create: async () => session() };
  }
  /** No Nano, a GPU for the downloadable model, and its worker played by a
   *  script: `loadMs` to load, `fail` to refuse. */
  const downloadable = async (page, { loadMs = 300, fail = "" } = {}) => {
    await page.addInitScript(() => {
      delete self.LanguageModel;
      Object.defineProperty(navigator, "gpu", {
        configurable: true,
        value: { requestAdapter: async () => ({ features: new Set(), limits: {} }) },
      });
    });
    await page.route("**/js/local-llm.worker.js*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/javascript",
        body: `self.onmessage = async ({ data: m }) => {
          if (m.type !== "load") return;
          for (let i = 1; i <= 10; i++) {
            await new Promise((r) => setTimeout(r, ${loadMs / 10}));
            postMessage({ type: "progress", model: m.model, loaded: i * 1e8, total: 1e9 });
          }
          postMessage(${fail ? `{ type: "load-error", model: m.model, message: ${JSON.stringify(fail)} }` : `{ type: "ready", model: m.model }`});
        };`,
      }),
    );
  };
  const context = (page, delay = 0) =>
    page.route("**/api/ask/context", async (route) => {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      await route
        .fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(CONTEXT) })
        .catch(() => {});
    });
  const field = (page) => page.locator(".gc .gc-comp textarea");
  const kept = (page) =>
    page.evaluate(() => JSON.parse(localStorage.getItem("gkChats") || "[]").map((c) => c.title));

  test("« Arrêter » during the search gives the question back", async ({ page }) => {
    await page.addInitScript(slowNano);
    await context(page, 5000);
    await home(page);
    await ask(page, "Une question");
    await expect(page.locator(".gc .gc-status")).toBeVisible();
    await page.locator(".gc .gc-stop").click();
    await expect(page.locator(".gc .gc-stop")).toHaveCount(0);
    await expect(field(page)).toHaveValue("Une question");
  });

  test("« Expliquer » during an answer is asked, and the first conversation kept", async ({ page }) => {
    await page.addInitScript(slowNano);
    await context(page);
    await home(page);
    await ask(page, "Première question");
    await expect(page.locator(".gc .gc-ai-live")).toContainText("morceau", { timeout: 15000 });
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent("gk:explain", { detail: { text: "Le passage choisi." } })),
    );
    await expect(page.locator(".gc .gc-pq")).toContainText("Le passage choisi.");
    await expect(page.locator(".gc .gc-ai-live")).toContainText("morceau", { timeout: 15000 });
    expect(await kept(page)).toEqual(["Première question"]);
  });

  test("Entrée while an answer is written doesn't stop it", async ({ page }) => {
    await page.addInitScript(slowNano);
    await context(page);
    await home(page);
    await ask(page, "Première question");
    await expect(page.locator(".gc .gc-ai-live")).toContainText("morceau", { timeout: 15000 });
    await field(page).fill("La suivante");
    await field(page).press("Enter");
    await expect(page.locator(".gc div.gc-ai")).toContainText("morceau 59", { timeout: 15000 });
    await expect(field(page)).toHaveValue("La suivante");
  });

  test("a cancelled download comes back to the offer", async ({ page }) => {
    await downloadable(page, { loadMs: 20000 });
    await context(page);
    await home(page);
    await page.evaluate(() => window.dispatchEvent(new Event("gk:pin-chat")));
    await page.locator(".gc .gc-dl .gc-btn.pri").click();
    await page.locator(".gc-sheet .gc-btn.pri").click();
    await page.locator(".gc .gc-prog button").click();
    await expect(page.locator(".gc .gc-dl")).toBeVisible();
    await expect(page.locator(".gc .gc-dl [role=alert]")).toHaveCount(0);
  });

  test("a download cut by leaving the app is offered from where it was", async ({ page }) => {
    await downloadable(page);
    await context(page);
    await home(page);
    // Half the weights' parts, as a closed page leaves them (lib/model-parts.ts).
    await page.evaluate(async () => {
      localStorage.setItem("gk-local-llm", "1");
      const c = await caches.open("transformers-cache");
      const size = 80 * 8 * 1024 * 1024;
      for (const id of ["Qwen3.5-2B-ONNX", "LFM2-700M-ONNX"])
        for (let i = 0; i < 20; i++)
          await c.put(
            `https://huggingface.co/onnx-community/${id}/resolve/main/onnx/model_q4.onnx_data?gk-part=${i}.80.${size}.v1`,
            new Response("x"),
          );
    });
    await page.reload();
    // As in home(): the event is lost before the page is hydrated.
    await page.waitForFunction(() => window.chatListens, null, { timeout: 15000 });
    await page.evaluate(() => window.dispatchEvent(new Event("gk:pin-chat")));
    await expect(page.locator(".gc .gc-dl")).toContainText("168 Mo");
    const go = page.locator(".gc .gc-dl .gc-btn.pri");
    await expect(go).toContainText("Reprendre");
    // Agreed to already: no second confirmation.
    await go.click();
    await expect(page.locator(".gc .gc-prog")).toBeVisible();
    await expect(page.locator(".gc-sheet")).toHaveCount(0);
  });

  test("a download that fails says why, on the offer", async ({ page }) => {
    await downloadable(page, { fail: "503 for model.onnx" });
    await context(page);
    await home(page);
    await page.evaluate(() => window.dispatchEvent(new Event("gk:pin-chat")));
    await page.locator(".gc .gc-dl .gc-btn.pri").click();
    await page.locator(".gc-sheet .gc-btn.pri").click();
    await expect(page.locator(".gc .gc-dl [role=alert]")).toContainText("503 for model.onnx");
  });

  test("a key typed for one provider never follows to another", async ({ page }) => {
    await downloadable(page);
    await home(page);
    await page.evaluate(() => window.dispatchEvent(new Event("gk:pin-chat")));
    await page.locator(".gc .gc-top .gc-menu-btn").click();
    await page.locator(".gc .gc-more [role=menuitem]").filter({ hasText: "glages" }).click();
    await page.locator(".gc .gc-set .gc-btn-fit").first().click();
    await page.locator(".gc .gc-prov select").selectOption("openai");
    await page.locator(".gc .gc-prov input[type=password]").fill("sk-openai");
    await page.locator(".gc .gc-prov select").selectOption("anthropic");
    await expect(page.locator(".gc .gc-prov input[type=password]")).toHaveValue("");
  });
});
