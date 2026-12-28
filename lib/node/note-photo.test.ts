import { describe, expect, it, vi } from "vitest";

vi.mock("./vault-assets", () => ({
  resolveVaultAsset: (src: string, dir: string) => (src.includes("absent") ? null : `/vault/${dir}/${src}`),
  getVaultImage: (url: string) => ({
    w: url.includes("forum") ? 1200 : 800,
    h: url.includes("forum") ? 800 : 1000,
    avif: [[480, `${url}.480.avif`]],
    webp: [],
  }),
}));

import { notePhotoFigureHtml, notePhotoOf, notePhotoTitleHtml } from "./note-photo";

const fm = {
  title: "Michel Foucault (1926-1984)",
  image: "images/foucault.jpg",
  image_legende: "Foucault en 1968",
  image_credit: "Diário de Lisboa, domaine public",
  image_source: "https://commons.wikimedia.org/wiki/File:X.jpg",
};

describe("notePhotoOf", () => {
  it("reads the picture, its caption, credit and source", () => {
    expect(notePhotoOf(fm, "Philo")).toMatchObject({
      src: "/vault/Philo/images/foucault.jpg",
      caption: "Foucault en 1968",
      credit: "Diário de Lisboa, domaine public",
      source: "https://commons.wikimedia.org/wiki/File:X.jpg",
    });
  });

  it("falls back to the title for the caption", () => {
    expect(notePhotoOf({ ...fm, image_legende: undefined }, "")?.caption).toBe(fm.title);
  });

  it("shows nothing without an image, a file or a credit", () => {
    expect(notePhotoOf({ title: "x" }, "")).toBeNull();
    expect(notePhotoOf({ ...fm, image: "absent.jpg" }, "")).toBeNull();
    expect(notePhotoOf({ ...fm, image_credit: " " }, "")).toBeNull();
  });

  it("keeps only an https source", () => {
    expect(notePhotoOf({ ...fm, image_source: "javascript:alert(1)" }, "")?.source).toBeNull();
  });
});

describe("the picture's HTML", () => {
  it("escapes what the note says", () => {
    const p = notePhotoOf({ ...fm, image_legende: '<b>"x"</b>' }, "")!;
    expect(notePhotoFigureHtml(p) + notePhotoTitleHtml(p)).not.toContain("<b>");
  });

  it("both copies open the same popover", () => {
    const p = notePhotoOf(fm, "")!;
    expect(notePhotoFigureHtml(p)).toContain('popovertarget="note-photo-full"');
    expect(notePhotoTitleHtml(p)).toContain('id="note-photo-full" popover');
  });

  it("marks a picture wider than tall", () => {
    expect(notePhotoFigureHtml(notePhotoOf({ ...fm, image: "forum.jpg" }, "")!)).toContain("is-wide");
    expect(notePhotoFigureHtml(notePhotoOf(fm, "")!)).not.toContain("is-wide");
  });
});
