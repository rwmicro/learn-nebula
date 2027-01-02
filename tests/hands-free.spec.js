// The hands-free review (/cartes/entrainer/mains-libres/,
// components/review/HandsFree.tsx) with a fake SpeechSynthesis, and a fake
// worker for the natural voice. The silences are real: they are played by the
// page's <audio>. What a card says, the order and the sound files are
// unit-tested (lib/hands-free.test.ts, lib/wav.test.ts).
import { test, expect } from "@playwright/test";

const URL = "/cartes/entrainer/mains-libres/";

function setup({ questions, voices, natural }) {
  const items = {};
  // All due, one day apart: the most overdue comes first.
  const cards = {};
  questions.forEach((x, i) => {
    items[`k${i}`] = { q: x.q, a: x.a, url: "/posts/x/", title: "Une note", added: "2026-01-01", chess: x.chess };
    cards[`k${i}`] = { s: 3, d: 5, iv: 3, reps: 2, lapses: 0, last: "2026-01-01", due: `2026-02-0${i + 1}` };
  });
  // First visit of the test only: what the page writes must last.
  if (!localStorage.getItem("srs:note:x")) {
    localStorage.setItem("srs:note:x", JSON.stringify({ v: 1, cards, newDay: "", newCount: 0, items }));
    localStorage.setItem("gk-hands-free-think", "3");
    if (natural) localStorage.setItem("gk-piper", "1");
  }
  window.__said = [];
  let timer = null;
  const synth = {
    getVoices: () => voices,
    speak(u) {
      if (!u.text.trim()) return;
      window.__said.push({ text: u.text, voice: u.voice?.name ?? null, at: performance.now() });
      u.onstart?.({});
      timer = setTimeout(() => {
        timer = null;
        u.onend?.({});
      }, 250);
    },
    cancel() {
      clearTimeout(timer);
      timer = null;
    },
    pause() {},
    resume() {},
    get speaking() {
      return !!timer;
    },
    pending: false,
    paused: false,
    addEventListener() {},
    removeEventListener() {},
  };
  Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = function (text) {
    this.text = text;
  };
}

const FR = [{ name: "Thomas", lang: "fr-FR", localService: true, voiceURI: "thomas" }];
const CARDS = [
  { q: "<p>Que fait <code>chmod</code> ?</p>", a: "<p>Il change les droits.</p>" },
  { q: "<p>Combien vaut <em>pi</em> ?</p>", a: "<p>Environ trois.</p>" },
];
const said = (page) => page.evaluate(() => window.__said.map((s) => s.text));

test("question, silence, answer, and no schedule moves", async ({ page }) => {
  await page.addInitScript(setup, {
    voices: FR,
    questions: [
      ...CARDS,
      { q: '<p>Quel est ce tableau ?</p><img src="/x.png">', a: "<p>La Joconde.</p>" },
      { q: "<p>Dérivée ?</p>", a: '<span class="katex"><annotation>\\frac{1}{x}</annotation></span>' },
    ],
  });
  await page.goto(URL);
  await expect(page.locator(".hf-size")).toContainText("2 cartes");
  // The picture and the formula are left out, and the page says so.
  await expect(page.locator(".hf")).toContainText("2 cartes laissées de côté");
  await page.getByRole("button", { name: "Commencer" }).click();

  await expect(page.locator(".hf-status")).toHaveText("À toi");
  await expect(page.locator(".hf-card")).not.toContainText("Il change les droits");
  await expect(page.locator(".hf-status")).toHaveText("Réponse", { timeout: 6000 });
  await expect(page.locator(".hf-card")).toContainText("Il change les droits");
  const first = await page.evaluate(() => window.__said);
  expect(first.map((s) => s.text)).toEqual(["Que fait chmod ?", "Il change les droits."]);
  expect(first[0].voice).toBe("Thomas");
  // The silence lasted what was asked (3 s), after a question of 250 ms.
  expect(first[1].at - first[0].at).toBeGreaterThan(3000);

  // The next card comes by itself, then its answer on demand.
  await expect(page.locator(".hf-count")).toHaveText("Carte 2 sur 2", { timeout: 6000 });
  await expect(page.locator(".hf-status")).toHaveText("À toi");
  await page.getByRole("button", { name: "Entendre la réponse" }).click();
  await expect.poll(() => said(page)).toContain("Environ trois.");
  await expect(page.locator(".hf-done")).toContainText("2 cartes écoutées", { timeout: 6000 });

  const cards = await page.evaluate(() => JSON.parse(localStorage.getItem("srs:note:x")).cards);
  expect(Object.values(cards).map((c) => [c.due, c.reps])).toEqual([1, 2, 3, 4].map((d) => [`2026-02-0${d}`, 2]));
});

test("pause holds the silence; repeat, next, stop", async ({ page }) => {
  await page.addInitScript(setup, { voices: FR, questions: CARDS });
  await page.goto(URL);
  await page.getByRole("button", { name: "Commencer" }).click();
  await expect(page.locator(".hf-status")).toHaveText("À toi");
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.locator(".hf-status")).toHaveText("En pause");
  // Longer than the silence: nothing moves while paused.
  await page.waitForTimeout(3500);
  expect(await said(page)).toHaveLength(1);
  await page.getByRole("button", { name: "Reprendre" }).click();
  await expect(page.locator(".hf-status")).toHaveText("Réponse", { timeout: 6000 });
  await page.getByRole("button", { name: "Réécouter la question" }).click();
  await expect.poll(async () => (await said(page)).filter((t) => t.startsWith("Que fait")).length).toBe(2);
  await page.getByRole("button", { name: "Carte suivante" }).click();
  await expect(page.locator(".hf-count")).toHaveText("Carte 2 sur 2");
  await page.getByRole("button", { name: "Arrêter" }).click();
  await expect(page.getByRole("button", { name: "Commencer" })).toBeVisible();
});

test("no voice for the cards: says so, offers no session", async ({ page }) => {
  await page.addInitScript(setup, {
    voices: [{ name: "Samantha", lang: "en-US", localService: true, voiceURI: "s" }],
    questions: CARDS,
  });
  await page.goto(URL);
  await expect(page.locator(".hf")).toContainText("Aucune de tes cartes");
  await expect(page.getByRole("button", { name: "Commencer" })).toHaveCount(0);
});

test.describe("natural voice", () => {
  test.use({ serviceWorkers: "block" });

  // Half a second of sound per passage, or a voice that can't load.
  const worker = (ok) => `self.onmessage = (e) => {
    const m = e.data;
    if (m.type === "load") self.postMessage(${ok ? '{ type: "ready", path: m.path, sampleRate: 8000 }' : '{ type: "load-error", path: m.path, message: "x" }'});
    else self.postMessage({ type: "audio", id: m.id, pcm: new Float32Array(4000) });
  };`;
  const open = async (page, ok) => {
    const refused = [];
    page.on("console", (m) => /Content Security Policy/.test(m.text()) && refused.push(m.text()));
    await page.route("**/js/natural-voice.worker.js", (r) =>
      r.fulfill({ contentType: "text/javascript", body: worker(ok) }),
    );
    await page.addInitScript(setup, { voices: FR, questions: CARDS, natural: true });
    await page.goto(URL);
    await expect(page.getByRole("switch")).toBeChecked();
    await page.getByRole("button", { name: "Commencer" }).click();
    return refused;
  };

  test("plays what the worker makes, through the page's <audio>", async ({ page }) => {
    const refused = await open(page, true);
    await expect(page.locator(".hf-status")).toHaveText("À toi");
    await expect(page.locator(".hf-status")).toHaveText("Réponse", { timeout: 6000 });
    expect(await said(page)).toEqual([]);
    expect(refused).toEqual([]);
  });

  test("falls back to the installed voice when it can't load", async ({ page }) => {
    await open(page, false);
    await expect(page.locator(".hf-status")).toHaveText("À toi");
    expect(await said(page)).toEqual(["Que fait chmod ?"]);
  });
});
