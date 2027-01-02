// What the pages show before React has hydrated and the data is in: the
// home's greeting and kept blocks (lib/home-kept.ts), Réviser's card
// (lib/returning.ts reviewCard), the account's silhouette. "Before" is made
// by refusing every script chunk: what is left is the HTML, the CSS and the
// inline bootstraps.
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

// No service worker: it would serve the chunks the tests refuse.
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "Mobile Chrome", "phone screens, once");
});

const noScripts = (page) => page.route("**/_next/static/chunks/**/*.js", (r) => r.abort());

/** A reader one note into each of the first two paths. */
function reading() {
  const { paths } = JSON.parse(readFileSync("out/home-data.json", "utf8"));
  const now = Math.floor(Date.now() / 1000);
  const out = {};
  for (const p of paths.filter((x) => x.notes.length > 2).slice(0, 2)) out[p.notes[0][0]] = { p: 1000, t: now - 9000, r: now - 9000 };
  return JSON.stringify(out);
}

test("a first visit is greeted before hydration", async ({ page }) => {
  await noScripts(page);
  await page.goto("/");
  const top = page.locator(".dash-top .dash-hello:visible");
  await expect(top).toHaveCount(1);
  await expect(top).toContainText("Bienvenue");
  await expect(page.locator(".dash-top .dash-date:visible")).not.toHaveText(/^\s*$/);
  await expect(page.locator(".dash-welcome")).toBeVisible();
  await expect(page.locator(".dash-sil")).toBeHidden();
});

test("a returning reader finds the last screen at once, at the same place", async ({ page }) => {
  await page.addInitScript((r) => localStorage.setItem("gkReading", r), reading());
  // The first launch has nothing kept: silhouettes until the paths are read.
  await page.goto("/");
  await expect(page.locator(".dash[data-settled]")).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gkHomeKept"))).toContain("dash-mine");
  const row = await page.locator(".dash-mine li").first().innerText();
  const at = () => page.evaluate(() => Math.round(document.querySelector(".dash-play-sec").getBoundingClientRect().y + scrollY));
  const settled = await at();

  await noScripts(page);
  await page.goto("/");
  await expect(page.locator(".dash-kept .dash-mine li").first()).toBeVisible();
  expect(await page.locator(".dash-kept .dash-mine li").first().innerText()).toBe(row);
  await expect(page.locator(".dash-sil")).toBeHidden();
  await expect(page.locator(".dash-wait .dash-quiet")).toContainText(/semaine/);
  // What follows barely moves when React takes over.
  expect(Math.abs((await at()) - settled)).toBeLessThan(60);
});

test("Réviser opens on the card it will keep", async ({ page }) => {
  await noScripts(page);
  await page.goto("/cartes/");
  await expect(page.locator(".rv-wait-new .rv-go")).toBeVisible();
  await expect(page.locator(".rv-wait-counts")).toBeHidden();
  await page.evaluate(() => localStorage.setItem("srs:x", '{"v":1,"cards":{"a:0":{"due":"2020-01-01","iv":1,"reps":1}}}'));
  await page.reload();
  await expect(page.locator(".rv-wait-counts .rv-go")).toBeVisible();
  await expect(page.locator(".rv-wait-new")).toBeHidden();
});

test("a signed-in account waits on its profile's silhouette", async ({ page }) => {
  await noScripts(page);
  await page.goto("/compte/");
  await expect(page.locator(".ap-wait")).toBeHidden();
  await page.evaluate(() => localStorage.setItem("gkAccount", '{"in":true}'));
  await page.reload();
  await expect(page.locator(".ap-wait")).toBeVisible();
  await expect(page.locator(".acct-loading")).toBeHidden();
});
