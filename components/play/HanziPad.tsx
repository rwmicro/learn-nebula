"use client";

import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import type HanziWriter from "hanzi-writer";
import { explainMistake, type Median, type Mistake } from "@/lib/hanzi";

export interface Strokes {
  strokes: string[];
  medians: Median[];
}
export interface PadResult {
  strokes: number;
  /** Strokes that took more than one try. */
  missed: number;
}
export interface PadHandle {
  /** Draw the whole character, then give the pen back at the same stroke. */
  show: () => Promise<void>;
  /** Flash the stroke expected. */
  hint: () => void;
}

/** hanzi-writer only reads hex and rgb() colours: the pad's own are hex
 *  custom properties (assets/css/ecrire.css), read when it mounts and when
 *  the theme changes. */
function colours(el: Element) {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    strokeColor: v("--ec-ink"),
    radicalColor: null,
    outlineColor: v("--ec-model"),
    drawingColor: v("--ec-pen"),
    highlightColor: v("--ec-hint"),
  };
}

/**
 * The square one writes in: hanzi-writer draws the strokes and accepts or
 * refuses each line, lib/hanzi.ts says what was wrong with a refused one.
 * Mounted once per character and pass (the parent's `key`); `outline` can
 * change meanwhile.
 */
export function HanziPad({
  ref,
  char,
  data,
  outline,
  intro = false,
  label,
  onStroke,
  onMistake,
  onDone,
}: {
  ref?: Ref<PadHandle>;
  char: string;
  data: Strokes;
  outline: boolean;
  /** Show how it is written before the reader's turn. */
  intro?: boolean;
  label: string;
  /** Strokes written so far. */
  onStroke: (n: number) => void;
  onMistake: (m: Mistake) => void;
  onDone: (r: PadResult) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const writer = useRef<HanziWriter | null>(null);
  const at = useRef(0);
  const start = useRef<() => void>(() => {});
  const handlers = useRef({ onStroke, onMistake, onDone });
  useEffect(() => {
    handlers.current = { onStroke, onMistake, onDone };
  });

  useImperativeHandle(ref, () => ({
    show: async () => {
      const w = writer.current;
      if (!w) return;
      await w.animateCharacter();
      if (writer.current === w) start.current();
    },
    hint: () => void writer.current?.highlightStroke(at.current),
  }));

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    let off = () => {};
    void import("hanzi-writer").then(({ default: Writer }) => {
      if (gone) return;
      const size = () => el.clientWidth;
      const pad = () => Math.round(size() * 0.06);
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const w = Writer.create(el, char, {
        width: size(),
        height: size(),
        padding: pad(),
        showCharacter: false,
        showOutline: outline,
        drawingWidth: Math.max(8, Math.round(size() / 32)),
        strokeAnimationSpeed: 1.4,
        delayBetweenStrokes: 180,
        strokeFadeDuration: calm ? 0 : 300,
        charDataLoader: () => data,
        ...colours(el),
      });
      writer.current = w;
      let missed = 0;
      let wrong = -1;
      start.current = () => {
        void w.quiz({
          quizStartStrokeNum: at.current,
          showHintAfterMisses: 2,
          highlightOnComplete: !calm,
          onMistake: (s) => {
            if (wrong !== s.strokeNum) missed++;
            wrong = s.strokeNum;
            handlers.current.onMistake(explainMistake(s.drawnPath.points, data.medians, s.strokeNum));
          },
          onCorrectStroke: (s) => {
            at.current = s.strokeNum + 1;
            handlers.current.onStroke(at.current);
          },
          onComplete: () => handlers.current.onDone({ strokes: data.strokes.length, missed }),
        });
      };
      if (intro) void w.animateCharacter().then(() => !gone && start.current());
      else start.current();

      const ro = new ResizeObserver(() => {
        if (size()) w.updateDimensions({ width: size(), height: size(), padding: pad() });
      });
      ro.observe(el);
      const paint = () => {
        const c = colours(el);
        void w.updateColor("strokeColor", c.strokeColor);
        void w.updateColor("outlineColor", c.outlineColor);
        void w.updateColor("drawingColor", c.drawingColor);
        void w.updateColor("highlightColor", c.highlightColor);
      };
      const dark = matchMedia("(prefers-color-scheme: dark)");
      window.addEventListener("theme:change", paint);
      dark.addEventListener("change", paint);
      off = () => {
        ro.disconnect();
        window.removeEventListener("theme:change", paint);
        dark.removeEventListener("change", paint);
        w.cancelQuiz();
      };
    });
    return () => {
      gone = true;
      off();
      writer.current = null;
      el.replaceChildren();
    };
    // One writer per mount: the parent's key changes with the character.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const w = writer.current;
    if (!w) return;
    void (outline ? w.showOutline() : w.hideOutline());
  }, [outline]);

  return (
    <div className="ec-pad" role="img" aria-label={label}>
      <svg className="ec-grid" viewBox="0 0 100 100" aria-hidden="true">
        <path d="M50 0v100M0 50h100M0 0l100 100M100 0L0 100" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="ec-draw" ref={box} />
    </div>
  );
}
