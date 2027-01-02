// /dictee/ end to end (components/play/Dictation.tsx), on a phone and on a
// computer: ten sounds written, two of them wrong, and what becomes of those
// two; pieces put in order for Chinese; the way in from a note. The answers
// come from the page's own list, by the clip it plays.
import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  // window.__clip: the last sound asked for.
  await page.addInitScript(() => {
    const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src");
    Object.defineProperty(HTMLMediaElement.prototype, "src", {
      ...d,
      set(v) {
        window.__clip = v;
        d.set.call(this, v);
      },
    });
  });
});

/** Open a language; its sounds. */
async function open(page, lang) {
  const list = page.waitForResponse((r) => r.url().includes(`/dictee-sons/${lang}.json`));
  await page.goto(`/dictee/#lang=${lang}`);
  const { sounds } = await (await list).json();
  await page.getByRole("button", { name: "Commencer" }).click();
  await expect(page.locator(".dc-run")).toBeVisible();
  return sounds;
}
const heard = async (page, sounds) => {
  const src = decodeURIComponent(await page.evaluate(() => window.__clip));
  return sounds.find((s) => src.endsWith(`/${s[4]}`));
};

test.describe("dictée", () => {
  test("ten sounds, two missed, kept for the reviews and played there", async ({ page }) => {
    const sounds = await open(page, "it");
    const missed = [];
    for (let i = 0; i < 10; i++) {
      const s = await heard(page, sounds);
      const wrong = i === 2 || i === 6;
      if (wrong) missed.push(s[0]);
      // Capitals and punctuation never count.
      await page.locator(".dc-run input").fill(wrong ? "zzz" : s[0].toUpperCase().replace(/[.?!,]/g, ""));
      await page.keyboard.press("Enter");
      await expect(page.locator(".dc-fb")).toContainText(wrong ? "C’était" : "Juste");
      await expect(page.locator(".dc-fb")).toContainText(s[0]);
      await page.keyboard.press("Enter");
    }
    await expect(page.locator(".dc-run h1")).toHaveText("Dictée terminée");
    await expect(page.locator(".dc-ring")).toContainText("8/10");
    for (const m of missed) await expect(page.locator(".dc-miss")).toContainText(m);

    const cards = () =>
      page.evaluate(() => (JSON.stringify({ ...localStorage }).match(/dictee-[\w-]+\\*":\{\\*"q/g) ?? []).length);
    await expect.poll(cards).toBe(2);
    await page.locator(".dc-add input").uncheck();
    await expect.poll(cards).toBe(0);
    await page.locator(".dc-add input").check();
    await expect.poll(cards).toBe(2);

    await page.getByRole("button", { name: "Refaire les ratés" }).click();
    await expect(page.locator(".dc-top")).toContainText("1 sur 2");
  });

  test("Chinese: pieces to put in order, or the pinyin typed without tones", async ({ page }) => {
    const sounds = await open(page, "zh");
    for (let i = 0; i < 2; i++) {
      const s = await heard(page, sounds);
      await expect(page.locator(".dc-bank .dc-chip").first()).toBeVisible();
      // Same pieces as the word, in its order; a piece can be several signs.
      let left = s[0].replace(/[^\p{L}\p{N}]/gu, "");
      while (left) {
        const free = page.locator(".dc-bank .dc-chip:not(.dc-used)");
        const names = await free.allTextContents();
        const at = names.findIndex((n) => left.startsWith(n.trim()));
        expect(at, `a piece for ${left}`).toBeGreaterThanOrEqual(0);
        await free.nth(at).click();
        left = left.slice(names[at].trim().length);
      }
      await page.getByRole("button", { name: "Vérifier" }).click();
      await expect(page.locator(".dc-fb")).toContainText("Juste");
      await page.getByRole("button", { name: "Continuer" }).click();
    }
  });

  test("the way in from a language note opens on its sounds", async ({ page }) => {
    const slug = "social-sciences/languages-dialects/espagnol/02-communication/salutations";
    await page.goto(`/posts/${slug}/`);
    await expect(page.locator(".dictee-invite a")).toHaveAttribute("href", `/dictee/#note=${slug}`);
    await page.goto(`/dictee/#note=${slug}`);
    await expect(page.locator('.dc-langs [aria-checked="true"]')).toContainText("Espagnol");
    await expect(page.locator(".dc-row.dc-on")).toContainText("Salutations");
  });

  test("the dictation fits the screen, closes with Escape", async ({ page }) => {
    await open(page, "de");
    const b = await page.getByRole("button", { name: "Vérifier" }).boundingBox();
    expect(b.y + b.height).toBeLessThanOrEqual(page.viewportSize().height);
    expect(await page.evaluate(() => document.querySelector(".dc-run").scrollWidth <= innerWidth)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.locator(".dc-run")).toHaveCount(0);
  });

  test("with the keyboard up, the picture makes room for the field and its button", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone only");
    await open(page, "it");
    await expect(page.locator(".dc-scene")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 430 });
    await expect(page.locator(".dc-scene")).toBeHidden();
    await page.locator(".dc-run input").fill("zzz");
    await page.keyboard.press("Enter");
    await expect(page.locator(".dc-fb")).toBeVisible();
    await expect(page.locator(".dc-scene")).toBeHidden();
    const b = await page.getByRole("button", { name: "Continuer" }).boundingBox();
    expect(b.y + b.height).toBeLessThanOrEqual(430);
  });
});
