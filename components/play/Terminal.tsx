"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocale } from "@/lib/client/use-locale";
import { t, type I18nVars } from "@/lib/i18n";
import { Shell, type Chunk } from "@/lib/shell";
import { MISSIONS, buildMachine, checkMission, type Mission, type Verdict } from "@/lib/shell-missions";
import { SHELL_KEY, parseShell, type ShellDone } from "@/lib/shell-progress";

// /terminal/: LFCS missions in a simulated shell. The list, then
// (#mission=<id>) the tasks beside a terminal. The machine is lib/shell*.ts,
// in memory: leaving the mission or starting over rebuilds it. "Vérifier"
// looks at the files, never at what was typed.

type Tr = (key: string, vars?: I18nVars) => string;
type Notes = Record<string, { href: string; title: string }>;

/** A line of the screen. */
type Row =
  | { k: "in"; prompt: string; text: string }
  | { k: "out"; chunk: Chunk }
  | { k: "check"; verdicts: Verdict[] }
  | { k: "say"; key: string };

/** Rows kept on screen: more would slow typing down. */
const MAX_ROWS = 400;

const load = (): ShellDone => {
  try {
    return parseShell(localStorage.getItem(SHELL_KEY));
  } catch {
    return {};
  }
};

/** `code` in backquotes. */
function Rich({ text }: { text: string }) {
  return text.split("`").map((s, i) => (i % 2 ? <code key={i}>{s}</code> : <Fragment key={i}>{s}</Fragment>));
}

/** The colours of ls and grep (ANSI codes) as classes. */
function Ansi({ s }: { s: string }) {
   
  const parts = s.split(/\x1b\[(\d+)m/);
  return parts.map((p, i) => {
    if (i % 2 || !p) return null;
    const code = i ? parts[i - 1] : "0";
    return code === "0" ? <Fragment key={i}>{p}</Fragment> : <span key={i} className={`tm-c${code}`}>{p}</span>;
  });
}

const Tick = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);

export function Terminal({ notes }: { notes: Notes }) {
  const locale = useLocale();
  const tr: Tr = useCallback((k, v) => t(`terminal.${k}`, v, locale), [locale]);
  const [id, setId] = useState<string | null>(null);
  const [done, setDone] = useState<ShellDone>({});

  useEffect(() => {
    const read = () => {
      setDone(load());
      setId(location.hash.match(/^#mission=([a-z-]+)$/)?.[1] ?? null);
    };
    read();
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
  }, []);

  const finish = useCallback((mission: string) => {
    const now = load();
    if (!now[mission]) {
      now[mission] = Date.now();
      try {
        localStorage.setItem(SHELL_KEY, JSON.stringify(now));
      } catch {
        /* private mode: the mission still counts on screen */
      }
    }
    setDone(now);
  }, []);

  const mission = MISSIONS.find((m) => m.id === id);
  if (mission) return <Run key={mission.id} mission={mission} note={notes[mission.id]} tr={tr} onDone={finish} />;

  const n = MISSIONS.filter((m) => done[m.id]).length;
  return (
    <div className="tm">
      <p className="tm-progress">
        {tr("progress", { n, total: MISSIONS.length })}
        {locale !== "fr" && <span> {tr("langNote")}</span>}
      </p>
      <ol className="tm-list">
        {MISSIONS.map((m) => (
          <li key={m.id} className={done[m.id] ? "is-done" : undefined}>
            <a href={`#mission=${m.id}`}>
              <span className="tm-n" aria-hidden="true">
                {done[m.id] ? <Tick /> : MISSIONS.indexOf(m) + 1}
              </span>
              <span className="tm-card" lang="fr">
                <b>{m.title}</b>
                <span>{m.lead}</span>
                <span className="tm-tools">
                  {m.tools.map((x) => (
                    <code key={x}>{x}</code>
                  ))}
                </span>
              </span>
              <span className="tm-go">
                {done[m.id] && <span className="sr-only">{tr("done")}. </span>}
                {tr(done[m.id] ? "again" : "go")}
              </span>
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}

// -------------------------------------------------------------- one mission

/** The keys a phone's keyboard hides. */
const KEYS = ["~", "/", "-", "|", ">", "*", "'", '"', "$", "{", "}", "\\", ";"];

/** Pressing a button leaves the focus, so a phone's keyboard, where it is. */
const keepFocus = (e: React.PointerEvent) => e.preventDefault();

function Key({ label, aria, run }: { label: string; aria?: string; run: () => void }) {
  return (
    <button type="button" aria-label={aria} onPointerDown={keepFocus} onClick={run}>
      {label}
    </button>
  );
}

function Run({ mission, note, tr, onDone }: { mission: Mission; note?: Notes[string]; tr: Tr; onDone: (id: string) => void }) {
  const [sh, setSh] = useState(() => new Shell(buildMachine(mission)));
  const [rows, setRows] = useState<Row[]>([{ k: "say", key: "help" }]);
  const [prompt, setPrompt] = useState(() => sh.prompt());
  const [line, setLine] = useState("");
  /** The lines already given to an unfinished command. */
  const [open, setOpen] = useState("");
  const [verdicts, setVerdicts] = useState<Verdict[] | null>(null);
  /** Per task: 1, the hint is shown; 2, the solution too. */
  const [help, setHelp] = useState<Record<number, number>>({});
  const at = useRef<number | null>(null);
  const draft = useRef("");
  const caret = useRef<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);
  const won = verdicts?.every((v) => v === true) ?? false;
  const next = MISSIONS[MISSIONS.indexOf(mission) + 1];
  const current = verdicts ? mission.tasks.findIndex((_, i) => verdicts[i] !== true) : 0;

  useEffect(() => {
    scrollTo(0, 0);
    // A phone's keyboard would cover the tasks.
    if (matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    const el = screen.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [rows, open]);
  useLayoutEffect(() => {
    if (caret.current !== null) input.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [line]);

  const print = (more: Row[], clear = false) => setRows((r) => [...(clear ? [] : r), ...more].slice(-MAX_ROWS));

  const verify = () => {
    const v = checkMission(mission, sh.fs);
    setVerdicts(v);
    print([{ k: "check", verdicts: v }]);
    if (v.every((x) => x === true)) onDone(mission.id);
  };

  const submit = (typed: string) => {
    const shown = { k: "in", prompt: open ? "> " : prompt, text: typed } as const;
    const el = screen.current;
    const w = ruler.current?.getBoundingClientRect().width;
    const cols = el && w ? Math.max(20, Math.floor((el.clientWidth - 24) / (w / 10))) : 80;
    const r = sh.run(open ? `${open}\n${typed}` : typed, cols);
    at.current = null;
    setLine("");
    if (r.incomplete) {
      setOpen(r.line);
      return print([shown]);
    }
    setOpen("");
    setPrompt(sh.prompt());
    print(sh.cleared ? [] : [shown, ...r.chunks.map((chunk) => ({ k: "out", chunk }) as const)], sh.cleared);
  };

  const restart = () => {
    const fresh = new Shell(buildMachine(mission));
    setSh(fresh);
    setPrompt(fresh.prompt());
    setRows([{ k: "say", key: "restarted" }]);
    setVerdicts(null);
    setOpen("");
    setLine("");
    at.current = null;
  };

  const recall = (step: -1 | 1) => {
    const h = sh.history;
    const from = at.current ?? h.length;
    const to = Math.min(h.length, Math.max(0, from + step));
    if (to === from) return;
    if (from === h.length) draft.current = line;
    at.current = to === h.length ? null : to;
    const text = to === h.length ? draft.current : h[to];
    caret.current = text.length;
    setLine(text);
  };

  const complete = () => {
    const pos = input.current?.selectionStart ?? line.length;
    const r = sh.complete(line.slice(0, pos));
    if (r.line === line.slice(0, pos) && r.choices.length)
      print([
        { k: "in", prompt, text: line },
        { k: "out", chunk: { s: `${r.choices.join("  ")}\n` } },
      ]);
    caret.current = r.line.length;
    setLine(r.line + line.slice(pos));
  };

  const insert = (s: string) => {
    const el = input.current;
    const a = el?.selectionStart ?? line.length;
    const b = el?.selectionEnd ?? a;
    caret.current = a + s.length;
    setLine(line.slice(0, a) + s + line.slice(b));
    el?.focus({ preventScroll: true });
  };

  /** On a phone the keyboard takes half the screen: the terminal (shorter
   *  then, terminal.css) goes to the top of what is left. */
  const onFocus = () => {
    if (!matchMedia("(pointer: coarse)").matches) return;
    setTimeout(() => {
      const el = screen.current;
      if (!el) return;
      el.scrollTop = el.scrollHeight;
      el.parentElement?.scrollIntoView({ block: "start" });
    }, 250);
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const ctrl = e.ctrlKey && !e.altKey && !e.metaKey;
    const el = e.currentTarget;
    if (e.key === "Enter") submit(line);
    else if (e.key === "ArrowUp") recall(-1);
    else if (e.key === "ArrowDown") recall(1);
    // On an empty line, Tab leaves the terminal, as anywhere on the page.
    else if (e.key === "Tab" && !e.shiftKey && line) complete();
    else if (ctrl && e.key === "c" && el.selectionStart === el.selectionEnd) {
      print([{ k: "in", prompt: open ? "> " : prompt, text: `${line}^C` }]);
      setOpen("");
      setLine("");
      at.current = null;
    } else if (ctrl && e.key === "l") print([], true);
    else if (ctrl && e.key === "u") {
      caret.current = 0;
      setLine(line.slice(el.selectionStart ?? 0));
    } else if (ctrl && e.key === "a") el.setSelectionRange(0, 0);
    else if (ctrl && e.key === "e") el.setSelectionRange(line.length, line.length);
    else return;
    e.preventDefault();
  };

  /** Several lines pasted: each is run, the last one waits for Enter. */
  const onPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text").replace(/\r/g, "");
    if (!text.includes("\n")) return;
    e.preventDefault();
    const el = e.currentTarget;
    const all = (line.slice(0, el.selectionStart ?? 0) + text + line.slice(el.selectionEnd ?? 0)).split("\n");
    const last = all.pop()!;
    if (all.length) submit(all.join("\n"));
    caret.current = last.length;
    setLine(last);
  };

  return (
    <div className="tm tm-run">
      <div className="tm-side">
        <a className="tm-back" href="#">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m15 5-7 7 7 7" />
          </svg>
          {tr("back")}
        </a>
        <div lang="fr">
          <h2 className="tm-title">{mission.title}</h2>
          <p className="tm-story">
            <Rich text={mission.story} />
          </p>
        </div>
        <h3 className="tm-h">{tr("tasks")}</h3>
        <ol className="tm-tasks">
          {mission.tasks.map((task, i) => {
            const v = verdicts?.[i];
            const shown = help[i] ?? 0;
            return (
              <li key={i} className={v === true ? "is-done" : v ? "is-bad" : undefined}>
                <span className="tm-n" aria-hidden="true">
                  {v === true ? <Tick /> : i + 1}
                </span>
                <div>
                  <p lang="fr">
                    <Rich text={task.text} />
                    {v === true && <span className="sr-only"> ({tr("ok")})</span>}
                  </p>
                  {typeof v === "string" && (
                    <p className="tm-why" lang="fr">
                      <Rich text={v} />
                    </p>
                  )}
                  {shown > 0 && (
                    <p className="tm-hint" lang="fr">
                      <Rich text={task.hint} />
                    </p>
                  )}
                  {shown > 1 && (
                    <pre className="tm-sol" dir="ltr">
                      {task.solution}
                    </pre>
                  )}
                  {shown < 2 && v !== true && (
                    <button type="button" className="tm-link" onClick={() => setHelp({ ...help, [i]: shown + 1 })}>
                      {tr(shown ? "solution" : "hint")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        {note && (
          <a className="tm-note" href={note.href}>
            {tr("note", { title: note.title })}
          </a>
        )}
      </div>

      <section className="tm-term" aria-label={tr("screen")}>
        {current >= 0 && (
          <p className="tm-now" lang="fr">
            <b>
              {current + 1}/{mission.tasks.length}
            </b>{" "}
            <Rich text={mission.tasks[current].text} />
          </p>
        )}
        {/* A click on the screen goes to the line, unless it selects text. */}
        { }
        <div
          className="tm-screen"
          dir="ltr"
          ref={screen}
          onClick={(e) => {
            if (!(e.target as Element).closest("a, button") && !getSelection()?.toString()) input.current?.focus({ preventScroll: true });
          }}
        >
          <div role="log" aria-live="polite">
            {rows.map((r, i) => (
              <RowView key={i} row={r} tr={tr} />
            ))}
          </div>
          <div className="tm-line">
            <span className="tm-prompt">{open ? "> " : prompt}</span>
            <input
              ref={input}
              value={line}
              onChange={(e) => {
                // A phone's keyboard "improves" quotes and dashes.
                const el = e.target;
                const fixed = el.value.replace(/[“”«»]/g, '"').replace(/[‘’]/g, "'").replace(/—/g, "--").replace(/…/g, "...");
                if (fixed !== el.value) caret.current = (el.selectionStart ?? 0) + fixed.length - el.value.length;
                setLine(fixed);
              }}
              onFocus={onFocus}
              onKeyDown={onKey}
              onPaste={onPaste}
              aria-label={tr("input")}
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
            />
          </div>
          <span className="tm-ruler" ref={ruler} aria-hidden="true">
            0000000000
          </span>
        </div>
        <div className="tm-keys" dir="ltr">
          <Key label="Tab" aria={tr("complete")} run={complete} />
          <Key label="↑" aria={tr("prev")} run={() => recall(-1)} />
          <Key label="↓" aria={tr("nextCmd")} run={() => recall(1)} />
          {KEYS.map((k) => (
            <Key key={k} label={k} run={() => insert(k)} />
          ))}
        </div>
        <div className="tm-bar">
          <button type="button" className="tm-ghost" onPointerDown={keepFocus} onClick={restart}>
            {tr("restart")}
          </button>
          <button type="button" className="tm-check" onPointerDown={keepFocus} onClick={verify}>
            {tr("check")}
          </button>
        </div>
        {won && (
          <div className="tm-won" role="status">
            <b>{tr("success")}</b>
            {next ? (
              <a href={`#mission=${next.id}`}>{tr("next", { title: next.title })}</a>
            ) : (
              <a href="#">{tr("back")}</a>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function RowView({ row, tr }: { row: Row; tr: Tr }) {
  if (row.k === "in")
    return (
      <div>
        <span className="tm-prompt">{row.prompt}</span>
        {row.text}
      </div>
    );
  if (row.k === "say") return <div className="tm-say">{tr(row.key)}</div>;
  if (row.k === "check")
    return (
      <div className="tm-report">
        <div>
          {tr("check")} : {tr("score", { n: row.verdicts.filter((v) => v === true).length, total: row.verdicts.length })}
        </div>
        {row.verdicts.map((v, i) => (
          <div key={i} className={v === true ? "tm-yes" : "tm-no"}>
            {v === true ? "✓" : "✗"} {i + 1}. {v === true ? tr("ok") : <span lang="fr">{v.replace(/`/g, "")}</span>}
          </div>
        ))}
      </div>
    );
  const c = row.chunk;
  if ("note" in c) return <div className="tm-say">{tr(`no_${c.note}`, c.vars)}</div>;
  return (
    <div className={c.err ? "tm-err" : undefined}>
      <Ansi s={c.s.replace(/\n$/, "")} />
    </div>
  );
}
