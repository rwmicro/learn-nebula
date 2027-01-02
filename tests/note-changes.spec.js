// "Modifiée depuis ta lecture" (lib/note-changes.ts): the line under the
// title, its sections, the marks in the lists. Needs pensine's history in the
// build (content/note-changes.json), so nothing runs on the fixture vault.
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

/** A note whose last step has a linked section, and the step's dates. */
function findNote() {
  let index = {};
  try {
    index = JSON.parse(fs.readFileSync("out/note-changes.json", "utf8"));
  } catch {
    /* no export to scan */
  }
  for (const slug of Object.keys(index)) {
    const file = path.join("out/posts", slug, "index.html");
    if (!fs.existsSync(file)) continue;
    const html = fs.readFileSync(file, "utf8");
    const box = /<details class="note-changed"[\s\S]*?<\/details>/.exec(html)?.[0] ?? "";
    const steps = /data-steps="([^"]+)"/.exec(box)?.[1].split(" ").map(Number) ?? [];
    const last = steps.length - 1;
    const id = new RegExp(`data-in="[^"]*\\b${last}[nc]"[^>]*><a href="#([^"]+)"`).exec(box)?.[1];
    if (id && steps.length > 1) return { slug, id, until: steps[last] };
  }
  return null;
}
const NOTE = findNote();

test.describe("Modifiée depuis ta lecture", () => {
  test.skip(!NOTE, "no note history in out/");
  const url = NOTE && `/posts/${NOTE.slug}/`;
  // Read a minute before or after the note's last edit.
  const seed = (page, delta) =>
    page.addInitScript(
      ([slug, r]) => {
        if (!localStorage.getItem("gkReading"))
          localStorage.setItem("gkReading", JSON.stringify({ [slug]: { p: 0, t: r, r } }));
      },
      [NOTE.slug, NOTE.until + delta],
    );

  test("says so and where, until it is marked as seen", async ({ page }) => {
    await seed(page, -60);
    await page.goto(url);
    const box = page.locator(".note-changed");
    await expect(box).toBeVisible();
    await expect(page.locator(`h2[id="${NOTE.id}"]`)).toHaveAttribute("data-changed", /.+/);
    await box.locator("summary").click();
    await expect(box.locator(`a[href="#${NOTE.id}"]`)).toBeVisible();
    const shown = await box.locator("li:not([hidden])").count();
    await expect(box.locator(".nc-n")).toHaveText(String(shown));
    await box.locator(".nc-seen").click();
    await expect(box).toBeHidden();
    await expect(page.locator("h2[data-changed]")).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".read-state.is-read")).toBeAttached();
    await expect(box).toBeHidden();
  });

  test("says nothing of a note unread, or read since", async ({ page }) => {
    await page.goto(url);
    await expect(page.locator(".read-state")).toBeVisible();
    await expect(page.locator(".note-changed")).toBeHidden();
    await seed(page, 60);
    await page.reload();
    await expect(page.locator(".read-state.is-read")).toBeAttached();
    await expect(page.locator(".note-changed")).toBeHidden();
  });

  test("marks the note in its folder, and filters", async ({ page }) => {
    await seed(page, -60);
    await page.goto(`/notes/${NOTE.slug.replace(/\/[^/]+$/, "")}/`);
    const row = page.locator(`.nb-note[href="${url}"]`);
    await expect(row.locator(".changed-mark")).toBeVisible();
    await expect(page.locator(".changed-mark")).toHaveCount(1);
  });
});
