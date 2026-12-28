// The phone note's bottom toolbar (lib/node/note-app.ts, public/js/note-app.js):
// one row of icons that leaves while reading down, and whose sprout unfolds
// the question field. With a fake Gemini Nano, as in chat.spec.js.
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

/** An exported note long enough to scroll, with a "next" note. */
function findNote() {
  let hit = null;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (hit) return;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name === "index.html") {
        const html = fs.readFileSync(full, "utf8");
        if (/class="na-next"/.test(html) && (html.match(/<h2[\s>]/g) ?? []).length >= 5)
          hit = "/" + path.relative("out", dir).split(path.sep).join("/") + "/";
      }
    }
  };
  try {
    walk(path.join("out", "posts"));
  } catch {
    /* no export to scan */
  }
  return hit;
}
const NOTE = findNote();

function fakeNano() {
  const session = () => ({
    clone: async () => session(),
    destroy() {},
    async *promptStreaming() {
      yield "Réponse du jardin.";
    },
    prompt: async () => "Réponse du jardin.",
  });
  self.LanguageModel = { availability: async () => "available", create: async () => session() };
}

test.describe("Note toolbar (phone)", () => {
  test.skip(({ isMobile }) => !isMobile, "the toolbar only exists on a phone");
  test.skip(!NOTE, "no note to open in out/");

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(fakeNano);
    await page.goto(NOTE);
    await page.waitForLoadState("networkidle");
  });

  const bar = (page) => page.locator(".na-toolbar");
  const scrollTo = (page, top) => page.evaluate((t) => window.scrollTo({ top: t, behavior: "instant" }), top);

  test("is one named row, without the old ask field", async ({ page }) => {
    await expect(page.locator(".gk-pinned-trigger")).toBeAttached();
    await expect(page.locator(".gk-pinned-trigger")).toBeHidden();
    const tools = bar(page).locator(".na-tools button");
    await expect(tools).toHaveCount(4);
    for (const b of await tools.all()) await expect(b).toHaveAccessibleName(/.+/);
    expect((await bar(page).boundingBox()).height).toBeLessThan(60);
  });

  test("leaves on the way down, comes back on the way up", async ({ page }) => {
    await scrollTo(page, 600);
    await expect(bar(page)).toHaveCSS("opacity", "0");
    await scrollTo(page, 500);
    await expect(bar(page)).toHaveCSS("opacity", "1");
  });

  test("the sprout unfolds the field; closing gives the icons back", async ({ page }) => {
    const input = bar(page).locator(".na-ask input");
    await expect(input).toBeHidden();
    await bar(page).locator("[data-na-ask-open]").click();
    await expect(input).toBeVisible();
    await expect(bar(page).locator(".na-next")).toBeHidden();
    // The mic, until there is something to send.
    await expect(bar(page).locator(".na-ask-mic")).toBeVisible();
    await expect(bar(page).locator(".na-ask-send")).toBeHidden();
    await input.fill("Pourquoi ?");
    await expect(bar(page).locator(".na-ask-mic")).toBeHidden();
    await expect(bar(page).locator(".na-ask-send")).toBeVisible();
    await bar(page).locator("[data-na-ask-close]").click();
    await expect(input).toBeHidden();
    await expect(bar(page).locator(".na-next")).toBeVisible();
    // From a keyboard, the field takes the focus.
    await bar(page).locator("[data-na-ask-open]").press("Enter");
    await expect(input).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(input).toBeHidden();
  });

  test("the mic writes in the field", async ({ page }) => {
    await page.addInitScript(() => {
      window.webkitSpeechRecognition = window.SpeechRecognition = class {
        start() {
          setTimeout(() => {
            this.onresult({ results: [[{ transcript: "Bonjour le jardin" }]] });
            this.onend();
          }, 50);
        }
        stop() {}
        abort() {}
      };
    });
    await page.reload();
    await bar(page).locator("[data-na-ask-open]").click();
    await bar(page).locator(".na-ask-mic").click();
    await expect(bar(page).locator(".na-ask input")).toHaveValue("Bonjour le jardin");
    await expect(bar(page).locator(".na-ask-send")).toBeVisible();
  });

  test("a question opens the chat about this note", async ({ page }) => {
    let body = null;
    await page.route("**/api/ask/context", (route) => {
      body = route.request().postData();
      return route.fulfill({ json: { system: "s", user: "QUESTION : q", sources: [] } });
    });
    await bar(page).locator("[data-na-ask-open]").click();
    await bar(page).locator(".na-ask input").fill("De quoi parle cette note ?");
    await bar(page).locator(".na-ask-send").click();
    await expect(page.locator(".gc")).toContainText("De quoi parle cette note ?");
    await expect(page.locator(".gc")).toContainText("Réponse du jardin.", { timeout: 15000 });
    // Searched where the note lives, not in the whole garden.
    expect(JSON.parse(body).scope).toBe(NOTE.split("/").slice(2, -2).join("/"));
  });
});
