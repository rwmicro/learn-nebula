"use client";

// "Demander au jardin": the site's single AI assistant, as a chat page in
// the manner of the ChatGPT / Claude apps — full screen on a phone, a tall
// panel on the right from 640px. Mounted site-wide in the root layout.
//
// Every answer is written on the reader's device (lib/client/garden-ai.ts): Chrome's
// Gemini Nano when it covers the language, else Qwen3.5-2B downloaded once
// after the reader agrees (lib/client/local-llm.ts). The server only retrieves the
// passages and builds the prompt (/api/ask/context). Its own LLM is not
// offered (SERVER_LLM_OFFERED); without a model the chat says so.
//
// Opened by:
//   • the note's "Demander sur cette note…" bar (phones) / sprout button;
//   • "Expliquer" and "Avec mes mots" in the selection menu (`gk:explain`,
//     `gk:explain-own`, public/js/selection-menu.js);
//   • the home page's field (`gk:chat-ask`), `gk:pin-chat`;
//   • `gk:ai-setup` (public/js/translate.js) opens only the download sheet.
// Conversations stay in this browser (lib/chat-history.ts): the home lists
// the last ones (« Reprendre »), « Tout voir » groups them by note.
//
// From 640px, desktop tools: the history as a column with a search (☰), a
// panel the reader can widen (drag its edge, or « Élargir »), « Côte à côte »
// (the page beside the chat, never under it: lib/client/chat-dock.ts), the ⋯ menu
// (rename, pin, Markdown export, delete), keyboard shortcuts (Ctrl/⌘ J,
// Ctrl/⌘ ⇧ O, Ctrl/⌘ \, Échap, ↑). Everywhere: formulas drawn by KaTeX
// (loaded on demand), the answer's « [n] » as source pastilles that show their
// passage and find it in the note, editing a question, follow-ups under an
// answer, and « + » to attach the section on screen, the selection or
// another note.

import { useCallback, useEffect, useRef, useState } from "react";
import { liquidGlassLater } from "@/lib/client/glass/load";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { hasMath, markdownToHtml } from "@/lib/markdown-lite";
import { escapeHtml } from "@/lib/escape";
import {
  askContext,
  askServerAnswer,
  chatHistory,
  lastPassage,
  preferredLang,
} from "@/lib/client/chat-ask";
import {
  detectLanguage,
  nanoAvailability,
  nanoSetAsideReason,
  resetNano,
  warmNano,
  type Availability,
} from "@/lib/client/browser-ai";
import {
  CORRECTOR,
  deleteLocalModel,
  loadLocalModel,
  localModelCached,
  localModelPartial,
  localModelDownloadedOn,
  localModelEnabled,
  localModelError,
  localModelLoaded,
  localModelSupported,
  localModelLoading,
  localModel,
  onLoadProgress,
  setLocalModelEnabled,
  storageFree,
  type LoadProgress,
} from "@/lib/client/local-llm";
import {
  SERVER_LLM_OFFERED,
  aiRoute,
  deviceWord,
  generateOnDevice,
  isEngine,
  providerError,
  type AiRoute,
} from "@/lib/client/garden-ai";
import { providerLabel } from "@/lib/client/ai/provider";
import {
  SOCRATIC_RULES,
  cardSystem,
  explainSystemDevice,
  explainUser,
  parseCard,
  parseExplainFeedback,
  replyLangHint,
} from "@/lib/ask-prompts";
import {
  chatTitle,
  loadChats,
  type ChatMessage,
  type ChatMode,
  type ChatSource,
  type Conversation,
} from "@/lib/chat-history";
import {
  addQuestion,
  loadNoteDeck,
  noteSlugFromPath,
  saveNoteDeck,
} from "@/lib/note-quiz";
import {
  conversationMarkdown,
  downloadSecondsLeft,
  exportFileName,
  nextSection,
  searchChats,
  searchNotes,
  tickDownload,
  type DownloadClock,
} from "@/lib/chat-tools";
import {
  canDock,
  dock,
  flashPassage,
  inDockFrame,
  isDocked,
  navigatePage,
  noteTextFromHtml,
  pageDoc,
  pageWindow,
  undock,
  visibleSection,
} from "@/lib/client/chat-dock";
// Type-only: erased at build, so lib/node/content.ts (node:fs) never reaches the bundle.
import type { ScopeOption } from "@/lib/node/content";
import { ThinkingSprout } from "@/components/chat/ThinkingSprout";
import { Ic } from "@/components/chat/chat-icons";
import { ChatHistory } from "@/components/chat/ChatHistory";
import { ChatRail } from "@/components/chat/ChatRail";
import { ChatSettings } from "@/components/chat/ChatSettings";
import { useConversations } from "@/components/chat/use-conversations";
import { AttachButton, AttachMenu, Composer, ModeTabs } from "@/components/chat/ChatComposer";
import { keepAwake } from "@/lib/client/wake-lock";
import { DownloadOffer, DownloadProgress } from "@/components/chat/ChatDownload";
import {
  DL_LATER_KEY,
  DL_GOING_KEY,
  LAYOUT_KEY,
  RAIL_KEY,
  REOPEN_KEY,
  SCOPE_KEY,
  SRC_COLORS,
  WIDTH_KEY,
  avColor,
  emptyConv,
  fmtGb,
  fmtMb,
  katexMath,
  katexReady,
  loadKatex,
  lsGet,
  lsSet,
  navigatorConnection,
  newId,
  readPage,
  relTime,
  sectionOf,
  type DlState,
  type Layout,
  type NoteRef,
  type PageNote,
  type Sheet,
  type SpeechRec,
} from "@/components/chat/chat-helpers";
import { scrollMotion } from "@/lib/client/scroll-motion";


export function GardenChat({ scopes = [] }: { scopes?: ScopeOption[] }) {
  const locale = useLocale();
  const tr = useCallback(
    (k: string, vars?: Record<string, string | number>) => t(k, vars, locale),
    [locale],
  );
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"chat" | "history" | "settings">("chat");
  const [page, setPage] = useState<PageNote | null>(null);
  const { conv, setConv, convRef, chats, setChats, store, persist, updateConv, removeChat } =
    useConversations();
  const [input, setInput] = useState("");
  // Passage waiting to be asked about (selection menu), shown above the field.
  const [passage, setPassage] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [route, setRoute] = useState<AiRoute | null>(null);
  // Gemini Nano as the settings show it: Chrome's availability for the
  // reader's language, "missing" without the API, "aside" once set aside.
  const [nano, setNano] = useState<Availability | "missing" | "aside" | null>(null);
  // Whether this is a note page, decided after mount: reading `location`
  // while rendering would put the trigger in the client's first render but
  // not in the exported HTML, and that hydration mismatch makes React
  // re-render the whole page, the note's <main> included.
  const [onNote, setOnNote] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [sheetSources, setSheetSources] = useState<ChatSource[]>([]);
  const [card, setCard] = useState<{
    front: string;
    back: string;
    writing: boolean;
    url: string;
    title: string;
  } | null>(null);
  const [dl, setDl] = useState<DlState>("idle");
  /** Why the last download or load failed, said on the offer's card. */
  const [dlError, setDlError] = useState("");
  /** The settings' switch: agreed to, whatever engine answers first. */
  const [localOn, setLocalOn] = useState(false);
  const [localOk, setLocalOk] = useState(true);
  const [progress, setProgress] = useState<LoadProgress | null>(null);
  const [waitingModel, setWaitingModel] = useState(false);
  // The weights are already on the device: a load reads them, it doesn't
  // download them again (the progress says so).
  const [fromCache, setFromCache] = useState(false);
  // What is really in Cache Storage (not what a localStorage date says), for
  // the settings page; and what the download sheet was opened for.
  const [onDisk, setOnDisk] = useState({ main: false, corrector: false, partial: 0 });
  const [setupFor, setSetupFor] = useState<"translate" | null>(null);
  const [toast, setToast] = useState("");
  const [storage, setStorage] = useState<{ free: number; used: number } | null>(
    null,
  );
  const [scopeMenu, setScopeMenu] = useState(false);
  const [dlLater, setDlLater] = useState(false);
  const [copied, setCopied] = useState(-1);
  const [canDictate, setCanDictate] = useState(false);
  const [listening, setListening] = useState(false);
  const [section, setSection] = useState<{ title: string; id: string } | null>(
    null,
  );
  const [wide, setWide] = useState(false);
  // --- desktop tools ---
  const [layout, setLayoutState] = useState<Layout>("overlay");
  const [docked, setDocked] = useState(false);
  const [dockable, setDockable] = useState(false);
  const [rail, setRail] = useState(false);
  const [railQuery, setRailQuery] = useState("");
  const [panelW, setPanelW] = useState(0);
  const [menu, setMenu] = useState<null | "more" | "attach">(null);
  const [attachNotes, setAttachNotes] = useState(false);
  const [noteQuery, setNoteQuery] = useState("");
  const [noteIndex, setNoteIndex] = useState<NoteRef[] | null>(null);
  const [passageFrom, setPassageFrom] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameText, setRenameText] = useState("");
  const [editing, setEditing] = useState(-1);
  const [editText, setEditText] = useState("");
  const [cite, setCite] = useState<{
    i: number;
    n: number;
    top: number;
    left: number;
    below: boolean;
  } | null>(null);
  const [, setMathTick] = useState(0);
  // The frame's page (« côte à côte »): its chat only forwards (lib/client/chat-dock.ts).
  const [passive, setPassive] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const citeTimer = useRef(0);
  /** The last text the reader selected in the page, for « + ». */
  const lastSel = useRef("");
  const layoutRef = useRef<Layout>("overlay");
  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  /** A source to light up once the frame shows its note. */
  const pendingFlash = useRef<{ path: string; hash: string; excerpt?: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // A question asked before the reader agreed to the download, sent after.
  const pendingRef = useRef<(() => void) | null>(null);
  const sendRef = useRef<
    (text: string, opts?: { passage?: string; mode?: ChatMode }) => void
  >(() => {});
  const resumeRef = useRef<(c: Conversation) => void>(() => {});
  /** The selection « + » offers, read when the menu opens. */
  const [selShown, setSelShown] = useState("");
  const word = deviceWord();


  function showToast(text: string) {
    setToast(text);
    window.setTimeout(() => setToast((t2) => (t2 === text ? "" : t2)), 3200);
  }

  // --- the download --------------------------------------------------------
  // The clock behind "time left": restarted with each new download.
  const [secsLeftRaw, setSecsLeftRaw] = useState<number | null>(null);
  const dlClock = useRef<{ clock: DownloadClock | null; last: number }>({ clock: null, last: 0 });
  useEffect(
    () =>
      onLoadProgress((p) => {
        const c = dlClock.current;
        c.clock = tickDownload(c.clock, c.last, p.loaded, Date.now());
        c.last = p.loaded;
        setProgress(p);
        setSecsLeftRaw(downloadSecondsLeft(c.clock, p.loaded, p.total, Date.now()));
      }),
    [],
  );
  useEffect(() => {
    if (dl === "loading") void localModelCached().then(setFromCache);
  }, [dl]);
  useEffect(() => {
    if (!sheet) setSetupFor(null);
  }, [sheet]);
  const refreshOnDisk = useCallback(async () => {
    const [main, corrector, partial, ok] = await Promise.all([
      localModelCached(),
      localModelCached(CORRECTOR),
      localModelPartial(),
      localModelSupported(),
    ]);
    setOnDisk({ main, corrector, partial });
    setLocalOk(ok);
    setLocalOn(ok && localModelEnabled() && (main || localModelLoaded() || localModelLoading()));
  }, []);
  useEffect(() => {
    // The offer says how much of a cut download is already here.
    if (view === "settings" || route === "download") void refreshOnDisk();
  }, [view, dl, route, refreshOnDisk]);
  /** Chrome's error for a Nano set aside, said in the reader's words. */
  function nanoWhy(why: string): string {
    if (why === "echo") return tr("chat.nanoEcho");
    if (/NotAllowed/i.test(why)) return tr("chat.nanoWhyRefused");
    if (/Quota|space|storage/i.test(why)) return tr("chat.nanoWhySpace");
    if (/NotSupported|language/i.test(why)) return tr("chat.nanoWhyLang");
    if (/Network|download/i.test(why)) return tr("chat.nanoWhyDownload");
    return tr("chat.nanoWhyOther", { why });
  }

  /** The "couldn't answer" line, with the device model's own reason when it
   *  gave one (a load error, or the worker stopped, as for memory). */
  function noAnswer(r: AiRoute): string {
    if (r === "nano") {
      // Nano is now set aside for this tab: say why, and what comes next.
      const why = nanoSetAsideReason();
      if (!why) return tr("chat.errNoAnswer");
      return `${tr("chat.errNoAnswer")}\n\n${tr("chat.nanoFailed", { why: nanoWhy(why) })}`;
    }
    if (r === "provider") {
      // The reader's own provider: say what to check (the next engine,
      // when there is one, has already been tried).
      const why = providerError();
      const p = providerLabel();
      if (!why || !p) return tr("chat.errNoAnswer");
      const hint =
        why === "unreachable"
          ? tr(p.local ? "chat.provUnreachableLocal" : "chat.provUnreachable", { name: p.name })
          : why === "empty"
            ? tr("chat.provEmpty", { name: p.name })
            : tr("chat.provError", { name: p.name, why });
      return `${tr("chat.errNoAnswer")}\n\n${hint}`;
    }
    const why = r === "local" ? localModelError() : "";
    return why ? `${tr("chat.errNoAnswer")}\n\n${tr("chat.errDevice", { why })}` : tr("chat.errNoAnswer");
  }

  function startDownload() {
    setLocalModelEnabled(true);
    setRoute((r) => (r === "download" ? "local" : r));
    setDl("loading");
    setDlError("");
    setSheet(null);
    setGoing(true);
    // A phone that goes dark cuts the download.
    const release = keepAwake();
    loadLocalModel().then(async (ok) => {
      release();
      setGoing(false);
      if (ok) {
        setDl("ready");
        // A question is waiting: from here on it is being read.
        setWaitingModel(false);
        // Said only when it is true: the browser may have had no room.
        const kept = await localModelCached();
        showToast(
          tr(!kept ? "chat.dlReadyNotKept" : word === "phone" ? "chat.dlReadyPhone" : "chat.dlReadyDevice"),
        );
      } else loadFailed();
    });
  }

  function setGoing(on: boolean) {
    try {
      if (on) sessionStorage.setItem(DL_GOING_KEY, "1");
      else sessionStorage.removeItem(DL_GOING_KEY);
    } catch {
      /* ignore */
    }
  }

  /** The model didn't load: back to the offer, with the reason, unless the
   *  reader stopped it. */
  function loadFailed() {
    setDl("idle");
    setWaitingModel(false);
    if (localModelEnabled()) {
      setDlError(tr("chat.dlFailed", { why: localModelError() || "?" }));
      setDlLater(false);
    }
    void refreshRoute();
  }

  async function openConfirm() {
    setStorage(await storageFree());
    setSheet("confirm");
  }

  async function refreshNano() {
    if (!("LanguageModel" in self)) return setNano("missing");
    if (nanoSetAsideReason()) return setNano("aside");
    setNano(await nanoAvailability(preferredLang()));
  }
  // --- opening -------------------------------------------------------------
  const refreshRoute = useCallback(async (questionLang = "") => {
    const r = await aiRoute(preferredLang(), questionLang);
    setRoute(r);
    if (r === "local" && localModelLoaded()) setDl("ready");
    return r;
  }, []);

  /** Open the chat; false (and the "not available here" sheet) when nothing
   *  on this device can answer. */
  async function openChat(): Promise<boolean> {
    const r = route ?? (await refreshRoute());
    if (r === "none") {
      setSheet("unsupported");
      return false;
    }
    setPage(readPage());
    setOpen(true);
    setView("chat");
    if (layoutRef.current === "dock") enterDock();
    return true;
  }

  function closeChat() {
    try {
      sessionStorage.removeItem(REOPEN_KEY);
    } catch {
      /* ignore */
    }
    setMenu(null);
    setCite(null);
    if (isDocked()) leaveDock(false);
    setOpen(false);
    setScopeMenu(false);
  }

  // --- layouts (from 640px) ------------------------------------------------
  function setLayout(l: Layout) {
    layoutRef.current = l;
    setLayoutState(l);
    lsSet(LAYOUT_KEY, l);
  }

  /** The page beside the chat, in a frame its exact width (lib/client/chat-dock.ts). */
  function enterDock() {
    if (isDocked() || !canDock()) return;
    dock({
      onPage: (win) => {
        const note = readPage();
        setPage(note);
        // A conversation not started yet follows the page being read.
        const c = convRef.current;
        if (!c.messages.length && c.note?.url !== note?.url) {
          updateConv((x) => ({
            ...x,
            note: note
              ? { title: note.title, url: note.url, discipline: note.discipline }
              : null,
            scope: note ? note.folder : x.scope,
          }));
        }
        // The page in the frame: the chat beside it is open.
        win.document.documentElement.setAttribute("data-chat-open", "");
        win.addEventListener("keydown", (e) => onKeyRef.current(e));
        win.document.addEventListener("selectionchange", () =>
          noteSelection(win),
        );
        const f = pendingFlash.current;
        if (f && win.location.pathname === f.path) {
          pendingFlash.current = null;
          window.setTimeout(
            () => flashPassage(win.document, { hash: f.hash, excerpt: f.excerpt }),
            300,
          );
        }
      },
    });
    setDocked(true);
  }

  /** Back over the page. When the reader moved to another page meanwhile,
   *  that page is loaded up here (and the chat reopens on it if `keepOpen`). */
  function leaveDock(keepOpen: boolean) {
    if (!isDocked()) return;
    const c = convRef.current;
    const { url, moved } = undock();
    setDocked(false);
    document.documentElement.style.removeProperty("--gc-total");
    if (moved) {
      try {
        if (keepOpen) {
          persist(c);
          sessionStorage.setItem(REOPEN_KEY, c.messages.length ? c.id : "new");
        } else sessionStorage.removeItem(REOPEN_KEY);
      } catch {
        /* ignore */
      }
      location.replace(url);
      return;
    }
    setPage(readPage());
  }

  function toggleDock() {
    setMenu(null);
    if (isDocked()) {
      setLayout("overlay");
      leaveDock(true);
    } else {
      setLayout("dock");
      enterDock();
    }
  }

  function toggleWide() {
    setMenu(null);
    if (layoutRef.current === "wide") return setLayout("overlay");
    setLayout("wide");
    if (isDocked()) leaveDock(true);
  }

  function noteSelection(win: Window) {
    const sel = win.getSelection();
    const text = sel?.toString().trim() ?? "";
    const node = sel?.anchorNode;
    const el = node && (node.nodeType === 1 ? (node as Element) : node.parentElement);
    if (text.length > 2 && !el?.closest(".gc")) lastSel.current = text.slice(0, 4000);
  }

  function focusComposer() {
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  /** Leave the conversation while an answer is being written: the writing
   *  stops, and what was asked and written so far is kept. */
  function leaveTurn() {
    const ctrl = abortRef.current;
    if (!ctrl) return;
    abortRef.current = null;
    ctrl.abort();
    const c = convRef.current;
    const last = c.messages.at(-1);
    persist(last?.role === "assistant" && !last.text ? { ...c, messages: c.messages.slice(0, -1) } : c);
  }

  function newConversation(mode: ChatMode = "answer", note = readPage()) {
    leaveTurn();
    let scope = "";
    try {
      scope = localStorage.getItem(SCOPE_KEY) ?? "";
    } catch {
      /* ignore */
    }
    const lang = scopes.find(
      (s) => note && note.url.startsWith(`/posts/${s.slug}/`),
    );
    if (lang) scope = lang.slug;
    else if (note) scope = note.folder;
    else if (!scopes.some((s) => s.slug === scope)) scope = "";
    const c = emptyConv(note, scope, mode);
    convRef.current = c;
    setConv(c);
    setPage(note);
    setInput("");
    setPassage("");
    setPassageFrom("");
    setEditing(-1);
    setRenaming(false);
    setCite(null);
    setBusy(false);
    setStatus("");
    setWaitingModel(false);
    setSection(null);
    setView("chat");
  }

  useEffect(() => {
    // In the frame beside the chat: forward everything to the chat up there.
    if (inDockFrame()) {
      setPassive(true);
      const top = window.parent as typeof window;
      const fwd = (e: Event) =>
        top.dispatchEvent(
          new top.CustomEvent(e.type, { detail: (e as CustomEvent).detail }),
        );
      const types = ["gk:pin-chat", "gk:explain", "gk:explain-own", "gk:chat-ask", "gk:ai-setup"];
      types.forEach((t2) => window.addEventListener(t2, fwd));
      setOnNote(location.pathname.startsWith("/posts/"));
      return () => types.forEach((t2) => window.removeEventListener(t2, fwd));
    }
    const s = store();
    if (s) setChats(loadChats(s));
    const l = lsGet(LAYOUT_KEY);
    layoutRef.current = l === "overlay" || l === "wide" ? l : "dock";
    setLayoutState(layoutRef.current);
    setRail(lsGet(RAIL_KEY) === "1");
    setPanelW(Number(lsGet(WIDTH_KEY)) || 0);
    setDockable(canDock());
    const onResize = () => {
      setDockable(canDock());
      if (isDocked() && !canDock()) leaveDock(true);
    };
    window.addEventListener("resize", onResize);
    const onKey = (e: KeyboardEvent) => onKeyRef.current(e);
    window.addEventListener("keydown", onKey);
    const onSel = () => noteSelection(window);
    document.addEventListener("selectionchange", onSel);
    // The « Demander » bar of the page beside the chat.
    const onFocusAsk = () => {
      if (isDocked()) focusComposer();
    };
    window.addEventListener("gk:chat-focus", onFocusAsk);
    // Reopen what was open before a reload or leaving « côte à côte ».
    let reopen = "";
    try {
      reopen = sessionStorage.getItem(REOPEN_KEY) ?? "";
      sessionStorage.removeItem(REOPEN_KEY);
    } catch {
      /* ignore */
    }
    if (reopen) {
      void openChat().then((ok) => {
        if (!ok) return;
        const c = s ? loadChats(s).find((x) => x.id === reopen) : undefined;
        if (c) resumeRef.current(c);
        else newConversation();
      });
    }
    try {
      setDlLater(sessionStorage.getItem(DL_LATER_KEY) === "1");
      // The page changed during the download: go on from where it was.
      if (sessionStorage.getItem(DL_GOING_KEY) === "1") {
        if (localModelEnabled()) startDownload();
        else sessionStorage.removeItem(DL_GOING_KEY);
      }
    } catch {
      /* ignore */
    }
    const w = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    setCanDictate(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
    setOnNote(location.pathname.startsWith("/posts/"));
    const mq = window.matchMedia("(min-width: 640px)");
    const onMq = () => setWide(mq.matches);
    onMq();
    mq.addEventListener("change", onMq);
    // No aiRoute() here: it asks for a WebGPU adapter, which can wake the GPU
    // on every page view. It runs when the chat (or its download sheet)
    // first opens; lib/client/local-llm.ts keeps the answer for the session.

    const passageOf = (e: Event) =>
      String((e as CustomEvent<{ text?: string }>).detail?.text ?? "")
        .trim()
        .slice(0, 4000);
    const onPin = async () => {
      if (await openChat()) newConversation();
    };
    const onExplain = async (e: Event) => {
      const text = passageOf(e);
      if (!text || !(await openChat())) return;
      newConversation("answer");
      sendRef.current("", { passage: text, mode: "answer" });
    };
    const onExplainOwn = async (e: Event) => {
      const text = passageOf(e);
      if (!text || !(await openChat())) return;
      newConversation("own");
      setPassage(text);
      setSection(sectionOf(text));
      requestAnimationFrame(() => inputRef.current?.focus());
    };
    // detail: { question?, here?, mode?, resume?: conversation id, view?: "history" }
    // (`here`: about the note on screen, from the phone toolbar's field; the desktop home's ask card: modes, "Reprendre", "Mes questions").
    const onAsk = async (e: Event) => {
      const d =
        (e as CustomEvent<{ question?: string; here?: boolean; mode?: ChatMode; resume?: string; view?: "history" }>).detail ?? {};
      const q = String(d.question ?? "").trim();
      if (!(await openChat())) return;
      if (d.view === "history") {
        setView("history");
        return;
      }
      if (d.resume) {
        const s = store();
        const c = s ? loadChats(s).find((x) => x.id === d.resume) : undefined;
        if (c) {
          resume(c);
          return;
        }
      }
      newConversation(d.mode === "socratic" || d.mode === "own" ? d.mode : "answer", d.here ? undefined : null);
      if (q) sendRef.current(q);
    };
    // `detail.for: "translate"` words the sheet for a translation, and
    // `detail.after` runs once the reader agreed to the download.
    const onSetup = async (e: Event) => {
      const d = (e as CustomEvent<{ for?: string; after?: () => void } | null>).detail;
      const r = await refreshRoute();
      setSetupFor(d?.for === "translate" ? "translate" : null);
      if (r === "none") setSheet("unsupported");
      else if (r === "download") {
        pendingRef.current = d?.after ?? null;
        openConfirm();
      } else d?.after?.();
    };
    window.addEventListener("gk:pin-chat", onPin);
    window.addEventListener("gk:explain", onExplain);
    window.addEventListener("gk:explain-own", onExplainOwn);
    window.addEventListener("gk:chat-ask", onAsk);
    window.addEventListener("gk:ai-setup", onSetup);
    // The reader saved or forgot their provider (settings, another tab's
    // storage event does not reach here): ask the routes again.
    const onEngine = () => void refreshRoute();
    window.addEventListener("gk:ai-engine", onEngine);
    return () => {
      window.removeEventListener("gk:ai-engine", onEngine);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("selectionchange", onSel);
      window.removeEventListener("gk:chat-focus", onFocusAsk);
      mq.removeEventListener("change", onMq);
      window.removeEventListener("gk:pin-chat", onPin);
      window.removeEventListener("gk:explain", onExplain);
      window.removeEventListener("gk:explain-own", onExplainOwn);
      window.removeEventListener("gk:chat-ask", onAsk);
      window.removeEventListener("gk:ai-setup", onSetup);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => abortRef.current?.abort(), []);
  // The note's reading bar hides its « Demander au jardin » while the chat
  // is open (assets/css/note/layout.css).
  useEffect(() => {
    document.documentElement.toggleAttribute("data-chat-open", open);
  }, [open]);

  // Formulas: KaTeX arrives the first time an answer holds one.
  useEffect(() => {
    if (katexReady() || busy) return;
    if (conv.messages.some((m) => m.role === "assistant" && hasMath(m.text)))
      void loadKatex()
        .then(() => setMathTick((n) => n + 1))
        .catch(() => {});
  }, [conv, busy]);

  // Beside the page: a reload brings the same conversation back.
  useEffect(() => {
    if (!docked || !open) return;
    try {
      sessionStorage.setItem(REOPEN_KEY, conv.messages.length ? conv.id : "new");
    } catch {
      /* ignore */
    }
  }, [docked, open, conv.id, conv.messages.length]);

  // The frame takes exactly the room the panel leaves.
  useEffect(() => {
    const el = sectionRef.current;
    if (!docked || !open || !el) return;
    const ro = new ResizeObserver(() =>
      document.documentElement.style.setProperty(
        "--gc-total",
        `${Math.round(el.getBoundingClientRect().width)}px`,
      ),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, [docked, open]);

  // A menu closes on a click elsewhere.
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      const t2 = e.target as Element | null;
      if (!t2?.closest?.(".gc-menu, .gc-menu-btn")) {
        setMenu(null);
        setAttachNotes(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [menu]);

  // Phones: the page under the chat doesn't scroll.
  useEffect(() => {
    if (!open || wide) return;
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = prev;
    };
  }, [open, wide]);

  // Follow the answer while it is written.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && busy) el.scrollTop = el.scrollHeight;
  }, [conv, busy, status]);

  // --- asking --------------------------------------------------------------
  async function send(
    text: string,
    opts: {
      passage?: string;
      passageFrom?: string;
      mode?: ChatMode;
      regenerate?: boolean;
    } = {},
  ) {
    const c0 = convRef.current;
    const mode = opts.mode ?? c0.mode;
    const pass = opts.passage ?? passage;
    const from = opts.passageFrom ?? (opts.passage === undefined ? passageFrom : "");
    // One answer at a time. The ref, not `busy`: a second Entrée while the
    // language is detected, or « Expliquer » pressed during an answer (which
    // opens a new conversation), see a state React hasn't rendered yet.
    if (abortRef.current || (!text.trim() && !pass)) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const mine = () => abortRef.current === ctrl;
    const letGo = () => {
      if (mine()) abortRef.current = null;
    };
    // Still inside the click: Chrome only starts Gemini Nano's first
    // download from a user activation, which detection and retrieval below
    // can outlast.
    if (route === "nano") warmNano(preferredLang());
    // A hint only: Chrome may have to fetch its detector first, and the
    // question doesn't wait for that.
    const lang = replyLangHint(
      (await Promise.race([
        detectLanguage(text || pass, { allowDownload: true }),
        new Promise<null>((res) => window.setTimeout(() => res(null), 1500)),
      ])) ?? "",
    );
    const r = await refreshRoute(lang);
    if (!mine()) return;
    if (r === "none") {
      letGo();
      setSheet("unsupported");
      return;
    }
    if (r === "download") {
      // Asked before agreeing to the download: ask for it, then send.
      letGo();
      pendingRef.current = () => send(text, opts);
      openConfirm();
      return;
    }

    const question = text.trim();
    const title =
      c0.title ||
      (mode === "own"
        ? tr("chat.modeOwn")
        : question
          ? chatTitle(question, tr("chat.explainTitle"))
          : tr("chat.explainTitle"));
    // Asked again: the question is the prompt, not also the last turn.
    const prior = chatHistory(opts.regenerate ? c0.messages.slice(0, -1) : c0.messages);
    if (!opts.regenerate) {
      updateConv((c) => ({
        ...c,
        mode,
        title,
        updated: Date.now(),
        messages: [
          ...c.messages,
          {
            role: "user",
            text: question || (mode === "own" ? "" : tr("chat.explainDefault")),
            ...(pass ? { passage: pass } : {}),
            ...(pass && from ? { passageFrom: from } : {}),
          },
        ],
      }));
    }
    setInput("");
    setPassage("");
    setPassageFrom("");
    setBusy(true);
    setStatus(mode === "own" ? tr("chat.writing") : tr("chat.searching"));
    const via: ChatMessage["via"] = isEngine(r) ? r : "server";
    const prov = r === "provider" ? providerLabel() : null;
    updateConv((c) => ({
      ...c,
      messages: [
        ...c.messages,
        {
          role: "assistant",
          text: "",
          via,
          ...(prov ? { by: `${prov.model} · ${prov.name}` } : {}),
          ...(mode === "own" ? { own: true } : {}),
        },
      ],
    }));
    const setLast = (patch: Partial<ChatMessage>) => {
      // The reader went to another conversation: its last message is not ours.
      if (!mine()) return;
      updateConv((c) => {
        const msgs = [...c.messages];
        msgs[msgs.length - 1] = { ...msgs[msgs.length - 1], ...patch };
        return { ...c, messages: msgs };
      });
    };
    /** « Arrêter »: what is written stays. Stopped before the first word, the
     *  question goes back to the field instead of staying without an answer. */
    const stopped = () => {
      if (!mine()) return;
      if (!convRef.current.messages.at(-1)?.text) {
        updateConv((c) => {
          const messages = c.messages.slice(0, -2);
          return { ...c, messages, title: messages.length ? c.title : "" };
        });
        setInput((cur) => cur || question);
        setPassage(pass);
        setPassageFrom(from);
      }
      setWaitingModel(false);
      finish(ctrl, true);
    };

    let system = "";
    let prompt = "";
    if (mode === "own") {
      system = explainSystemDevice(lang);
      prompt = explainUser(
        pass || lastPassage(c0.messages),
        question,
        c0.note?.title ?? "",
      );
    } else {
      // Retrieval on the server, writing here.
      try {
        const ctx = await askContext(
          {
            question: question || tr("chat.explainDefault"),
            selection: pass,
            scope: c0.scope,
            lang,
            socratic: mode === "socratic",
            ...(r === "provider" ? { budget: "large" as const } : {}),
          },
          ctrl.signal,
        );
        if (!ctx.ok) {
          setLast({
            text: tr(ctx.status === 429 ? "chat.errRate" : "chat.errContext"),
            failed: true,
          });
          return finish(ctrl, false);
        }
        const sources = ctx.sources;
        system = ctx.system;
        prompt = ctx.user;
        setLast({ sources });
        setStatus(
          sources.length > 1
            ? tr("chat.reading", {
                n: sources.length,
                titles: sources
                  .slice(0, 3)
                  .map((s) => s.title)
                  .join(", "),
              })
            : sources.length === 1
              ? tr("chat.readingOne", { title: sources[0].title })
              : tr("chat.writing"),
        );
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return stopped();
        setLast({ text: tr("chat.errContext"), failed: true });
        return finish(ctrl, false);
      }
    }
    if (mode === "socratic" && !system.includes("SOCRATIQUE"))
      system += `\n${SOCRATIC_RULES}`;

    if (r === "server" && SERVER_LLM_OFFERED) {
      await askServerAnswer(
        {
          mode,
          question,
          passage: pass,
          noteTitle: c0.note?.title,
          scope: c0.scope,
          lang,
        },
        ctrl.signal,
        {
          sources: (s) => setLast({ sources: s }),
          text: (t2) => {
            setStatus("");
            setLast({ text: t2 });
          },
          error: () => setLast({ text: tr("chat.errNoAnswer"), failed: true }),
          partialError: tr("chat.errNoAnswer"),
        },
      );
      return finish(ctrl, true);
    }
    if (r === "local" && !localModelLoaded()) {
      setWaitingModel(true);
      setDl("loading");
      // Loaded: it reads the passages now, which takes a while on a phone.
      // The card would still say « Chargement » until the first word.
      void loadLocalModel().then((ok) => ok && mine() && setWaitingModel(false));
    }
    try {
      const out = await generateOnDevice({
        route: isEngine(r) ? r : "local",
        system,
        prompt,
        history: prior,
        // A fallback answered (the provider was off, Nano failed): the
        // badge names who really wrote it.
        onEngine: (id) => {
          if (id !== r) setLast({ via: id, by: undefined });
        },
        lang: lang || preferredLang(),
        fallbackLang: preferredLang(),
        signal: ctrl.signal,
        onDownload: (f) =>
          setStatus(
            f < 1
              ? tr("chat.nanoDownloading", { pct: Math.floor(f * 100) })
              : tr("chat.writing"),
          ),
        onText: (t2) => {
          setWaitingModel(false);
          setStatus("");
          setLast({ text: t2 });
        },
      });
      if (!mine()) return;
      setWaitingModel(false);
      if (r === "local") {
        setDl(localModelLoaded() ? "ready" : "idle");
        // Not loaded: the next question offers the download again.
        if (!localModelLoaded()) void refreshRoute();
      }
      setLast(out ? { text: out } : { text: noAnswer(r), failed: true });
      finish(ctrl, !!out);
      // Nano may have just been set aside (it echoed its prompt): the
      // next question takes the next route, or offers the download.
      if (r === "nano") void refreshRoute();
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return stopped();
      setLast({ text: noAnswer(r), failed: true });
      finish(ctrl, false);
    }
  }

  function finish(ctrl: AbortController, save: boolean) {
    // Left for another conversation (leaveTurn): nothing here is its own.
    if (abortRef.current !== ctrl) return;
    abortRef.current = null;
    setBusy(false);
    setStatus("");
    updateConv((c) => ({ ...c, updated: Date.now() }), save);
  }

  function stop() {
    abortRef.current?.abort();
  }

  function regenerate() {
    const c = convRef.current;
    const lastUser = [...c.messages].reverse().find((m) => m.role === "user");
    if (!lastUser || busy) return;
    updateConv((x) => ({ ...x, messages: x.messages.slice(0, -1) }));
    void send(
      lastUser.text === tr("chat.explainDefault") ? "" : lastUser.text,
      {
        passage: lastUser.passage ?? "",
        regenerate: true,
      },
    );
  }

  // --- actions under an answer ---------------------------------------------
  async function copy(i: number, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(i);
      window.setTimeout(() => setCopied(-1), 1500);
    } catch {
      /* clipboard blocked */
    }
  }

  function rate(i: number, v: 1 | -1) {
    updateConv((c) => {
      const msgs = [...c.messages];
      msgs[i] = { ...msgs[i], rating: msgs[i].rating === v ? undefined : v };
      return { ...c, messages: msgs };
    }, true);
  }

  /** Read an answer aloud; the same button again stops it. */
  const speakingAt = useRef(-1);
  function speak(i: number, text: string) {
    try {
      const stop = speechSynthesis.speaking && speakingAt.current === i;
      speechSynthesis.cancel();
      speakingAt.current = -1;
      if (stop) return;
      // Without the Markdown and the « [1] » of the sources.
      const u = new SpeechSynthesisUtterance(text.replace(/\s*\[\d+\]/g, "").replace(/[*_`#>]/g, ""));
      speakingAt.current = i;
      u.lang = locale === "fr" ? "fr-FR" : locale;
      speechSynthesis.speak(u);
    } catch {
      /* no speech synthesis */
    }
  }

  /** The card being written: one asked for meanwhile replaces it. */
  const cardTurn = useRef(0);
  async function makeCard(i: number) {
    const c = convRef.current;
    const answer = c.messages[i]?.text ?? "";
    const question = c.messages
      .slice(0, i)
      .reverse()
      .find((m) => m.role === "user");
    const target =
      c.note ??
      (c.messages[i].sources?.[0]
        ? {
            title: c.messages[i].sources![0].title,
            url: c.messages[i].sources![0].url,
          }
        : null);
    if (!answer || !target) return;
    const r = await refreshRoute();
    if (!isEngine(r)) return;
    const turn = ++cardTurn.current;
    setCard({
      front: "",
      back: "",
      writing: true,
      url: target.url,
      title: target.title,
    });
    setSheet("card");
    try {
      const out = await generateOnDevice({
        route: r,
        system: cardSystem(replyLangHint(preferredLang())),
        prompt: `${question?.text ? `Question : ${question.text}\n\n` : ""}Explication :\n${answer}`,
        lang: preferredLang(),
        maxTokens: 300,
      });
      if (turn !== cardTurn.current) return;
      const parsed = out ? parseCard(out) : null;
      setCard(
        (cd) =>
          cd && {
            ...cd,
            writing: false,
            front: parsed?.front ?? question?.text ?? "",
            back: parsed?.back ?? answer.slice(0, 600),
          },
      );
    } catch {
      if (turn !== cardTurn.current) return;
      setCard(
        (cd) =>
          cd && {
            ...cd,
            writing: false,
            front: question?.text ?? "",
            back: answer.slice(0, 600),
          },
      );
    }
  }

  function addCard() {
    if (!card || !card.front.trim() || !card.back.trim()) return;
    const slug = noteSlugFromPath(card.url);
    if (!slug) return;
    try {
      const deck = loadNoteDeck(localStorage, slug);
      const next = addQuestion(
        deck,
        `chat-${newId()}`,
        {
          q: escapeHtml(card.front.trim()),
          a: escapeHtml(card.back.trim()),
          url: card.url,
          title: card.title,
        },
        null,
      );
      saveNoteDeck(localStorage, slug, next);
      window.dispatchEvent(
        new CustomEvent("gk:activity", { detail: { kind: "card" } }),
      );
    } catch {
      /* storage blocked */
    }
    setSheet(null);
    setCard(null);
    showToast(tr("chat.cardAdded"));
  }

  // --- dictation -----------------------------------------------------------
  function dictate() {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRec;
      webkitSpeechRecognition?: new () => SpeechRec;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = locale === "fr" ? "fr-FR" : locale;
    rec.interimResults = true;
    rec.onresult = (e) => {
      const said = Array.from(e.results)
        .map((r) => r[0].transcript)
        .join("");
      setInput(said);
    };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  }

  function chooseScope(value: string) {
    updateConv((c) => ({ ...c, scope: value }));
    setScopeMenu(false);
    try {
      localStorage.setItem(SCOPE_KEY, value);
    } catch {
      /* ignore */
    }
  }

  function resume(c: Conversation) {
    if (c.id === convRef.current.id && abortRef.current) return setView("chat");
    leaveTurn();
    convRef.current = c;
    setConv(c);
    setBusy(false);
    setStatus("");
    setWaitingModel(false);
    setEditing(-1);
    setRenaming(false);
    setCite(null);
    setView("chat");
  }

  // --- the ⋯ menu ----------------------------------------------------------
  const exportLabels = () => ({
    me: tr("chat.exportMe"),
    garden: tr("chat.title"),
    note: tr("chat.exportNote"),
    passage: tr("chat.exportPassage"),
    sources: tr("chat.sourcesTitle"),
  });

  async function copyMarkdown() {
    setMenu(null);
    try {
      await navigator.clipboard.writeText(
        conversationMarkdown(convRef.current, exportLabels(), location.origin),
      );
      showToast(tr("chat.exportCopied"));
    } catch {
      /* clipboard blocked */
    }
  }

  function downloadMarkdown() {
    setMenu(null);
    const c = convRef.current;
    const blob = new Blob([conversationMarkdown(c, exportLabels(), location.origin)], {
      type: "text/markdown;charset=utf-8",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = exportFileName(c.title);
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function startRename() {
    setMenu(null);
    setRenameText(convRef.current.title);
    setRenaming(true);
  }

  function commitRename() {
    const title = renameText.replace(/\s+/g, " ").trim().slice(0, 200);
    setRenaming(false);
    if (title && title !== convRef.current.title)
      updateConv((c) => ({ ...c, title }), true);
  }

  function togglePin() {
    setMenu(null);
    const pinned = !convRef.current.pinned;
    updateConv((c) => ({ ...c, pinned: pinned || undefined }), true);
    showToast(tr(pinned ? "chat.pinned" : "chat.unpinned"));
  }

  function deleteCurrent() {
    setMenu(null);
    // Before deleting: leaving an unfinished answer keeps its conversation.
    const { id } = convRef.current;
    newConversation();
    removeChat(id);
    showToast(tr("chat.convDeleted"));
  }

  // --- editing a question ----------------------------------------------------
  function startEdit(i: number) {
    const m = convRef.current.messages[i];
    if (!m || m.role !== "user" || busy) return;
    setEditing(i);
    setEditText(m.text === tr("chat.explainDefault") ? "" : m.text);
  }

  /** Send the edited question in place of the old one and what followed. */
  function submitEdit() {
    const i = editing;
    const m = convRef.current.messages[i];
    if (!m || busy) return;
    const text = editText.trim();
    if (!text && !m.passage) return;
    updateConv((c) => ({ ...c, messages: c.messages.slice(0, i) }));
    setEditing(-1);
    void send(text, { passage: m.passage ?? "", passageFrom: m.passageFrom ?? "" });
  }

  // --- « + »: attach the section on screen, the selection, a note ------------
  function attachSection() {
    setMenu(null);
    const sec = visibleSection(pageDoc(), pageWindow());
    if (!sec) return;
    setPassage(sec.text);
    setPassageFrom(tr("chat.fromSection", { title: sec.title }));
    focusComposer();
  }

  function attachSelection() {
    setMenu(null);
    if (!lastSel.current) return;
    setPassage(lastSel.current);
    setPassageFrom("");
    focusComposer();
  }

  function openNotePicker() {
    setAttachNotes(true);
    setNoteQuery("");
    if (noteIndex) return;
    const v = document
      .querySelector('meta[name="gk-notes-index"]')
      ?.getAttribute("content");
    fetch(`/notes-index.json${v ? `?v=${encodeURIComponent(v)}` : ""}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list: unknown) =>
        setNoteIndex(
          Array.isArray(list)
            ? (list as NoteRef[]).filter(
                (x) =>
                  x &&
                  typeof x.title === "string" &&
                  typeof x.href === "string" &&
                  /^\/(?!\/)/.test(x.href),
              )
            : [],
        ),
      )
      .catch(() => setNoteIndex([]));
  }

  async function attachNote(n: NoteRef) {
    setMenu(null);
    setAttachNotes(false);
    try {
      const r = await fetch(n.href);
      const text = r.ok ? noteTextFromHtml(await r.text()) : "";
      if (text) {
        setPassage(text);
        setPassageFrom(tr("chat.fromNote", { title: n.title }));
      }
    } catch {
      /* offline */
    }
    focusComposer();
  }

  // --- sources in the text ----------------------------------------------------
  function citeHtml(sources: ChatSource[]) {
    return (n: number) => {
      const s2 = sources[n - 1];
      if (!s2) return null;
      return `<button type="button" class="gc-cite" data-n="${n}" style="background:${
        SRC_COLORS[(n - 1) % SRC_COLORS.length]
      }" aria-label="${escapeHtml(tr("chat.citeAria", { n, title: s2.title }))}">${n}</button>`;
    };
  }

  function openCite(b: HTMLElement) {
    const wrap = b.closest<HTMLElement>("[data-i]");
    const main = mainRef.current;
    if (!wrap || !main) return;
    window.clearTimeout(citeTimer.current);
    const r = b.getBoundingClientRect();
    const mr = main.getBoundingClientRect();
    const below = r.top - mr.top < 220;
    setCite({
      i: Number(wrap.dataset.i),
      n: Number(b.dataset.n),
      top: below ? r.bottom - mr.top + 8 : mr.bottom - r.top + 8,
      left: Math.max(12, Math.min(r.left - mr.left - 140, mr.width - 12 - 304)),
      below,
    });
  }

  function closeCiteSoon() {
    window.clearTimeout(citeTimer.current);
    citeTimer.current = window.setTimeout(() => setCite(null), 260);
  }

  /** Find a cited passage in the page: this page lights it up, another one
   *  opens beside the chat (« côte à côte ») or in place of this page. */
  function showSource(src: ChatSource) {
    setCite(null);
    let u: URL;
    try {
      u = new URL(src.url, location.origin);
    } catch {
      return;
    }
    if (u.origin !== location.origin) return;
    if (u.pathname === pageWindow().location.pathname) {
      // On a phone the chat covers the page: close it first.
      if (!wide) closeChat();
      window.setTimeout(() => {
        if (!flashPassage(pageDoc(), { hash: u.hash, excerpt: src.excerpt }) && u.hash)
          pageWindow().location.hash = u.hash;
      }, wide ? 0 : 60);
      return;
    }
    if (isDocked()) {
      pendingFlash.current = { path: u.pathname, hash: u.hash, excerpt: src.excerpt };
      navigatePage(u.pathname + u.hash);
    } else location.assign(u.pathname + u.search + u.hash);
  }

  // --- the panel's width (drag its edge) --------------------------------------
  function startResize(e: React.PointerEvent) {
    const main = mainRef.current;
    if (!main || layoutRef.current === "wide") return;
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = main.getBoundingClientRect().width;
    let w = w0;
    const max = () => window.innerWidth - (isDocked() ? 600 : 120);
    const move = (ev: PointerEvent) => {
      w = Math.round(Math.max(360, Math.min(max(), w0 + x0 - ev.clientX)));
      setPanelW(w);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.documentElement.classList.remove("gc-resizing");
      lsSet(WIDTH_KEY, String(w));
    };
    document.documentElement.classList.add("gc-resizing");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function toggleRail() {
    const next = !rail;
    setRail(next);
    lsSet(RAIL_KEY, next ? "1" : "");
  }

  // --- keyboard -------------------------------------------------------------
  function onKey(e: KeyboardEvent) {
    if (e.defaultPrevented) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && !e.shiftKey && !e.altKey && k === "j") {
      e.preventDefault();
      if (open) closeChat();
      else void openChat().then((ok) => ok && focusComposer());
      return;
    }
    if (mod && e.shiftKey && !e.altKey && k === "o") {
      e.preventDefault();
      void (open ? Promise.resolve(true) : openChat()).then((ok) => {
        if (!ok) return;
        newConversation();
        focusComposer();
      });
      return;
    }
    if (mod && !e.altKey && (e.code === "Backslash" || e.key === "\\")) {
      if (!canDock()) return;
      e.preventDefault();
      if (open) toggleDock();
      else {
        setLayout("dock");
        void openChat();
      }
      return;
    }
    if (e.key === "Escape" && open) {
      if (cite || menu || renaming || editing >= 0 || scopeMenu || sheet) {
        e.preventDefault();
        setCite(null);
        setMenu(null);
        setRenaming(false);
        setEditing(-1);
        setScopeMenu(false);
        setSheet(null);
        return;
      }
      // Beside the page, closing would reload it: Échap only leaves the field.
      if (isDocked()) (document.activeElement as HTMLElement | null)?.blur();
      else if (wide) closeChat();
    }
  }
  // The window listeners call the latest closures through these refs.
  useEffect(() => {
    sendRef.current = (text, opts) => void send(text, opts);
    resumeRef.current = resume;
    onKeyRef.current = onKey;
  });

  // --- rendering -----------------------------------------------------------
  const model = localModel();
  const gb = model.gb.toLocaleString(locale);
  const msgs = conv.messages;
  const started = msgs.length > 0;
  // Phones: the composer pill floats over the end of the conversation
  // (chat.css), drawn as liquid glass; the conversation keeps room for it.
  const floating = open && started && view === "chat";
  useEffect(() => {
    const main = mainRef.current;
    const comp = main?.querySelector<HTMLElement>(":scope > .gc-comp-pill");
    if (!floating || !main || !comp) return;
    const phone = matchMedia("(max-width: 639.98px)");
    let off: (() => void) | null = null;
    const glass = () => {
      if (phone.matches && !off) off = liquidGlassLater(comp, "chat");
      else if (!phone.matches && off) {
        off();
        off = null;
      }
    };
    const measure = new ResizeObserver(() =>
      main.style.setProperty("--gc-comp-h", `${comp.offsetHeight}px`),
    );
    measure.observe(comp);
    glass();
    phone.addEventListener("change", glass);
    return () => {
      phone.removeEventListener("change", glass);
      measure.disconnect();
      off?.();
    };
  }, [floating]);
  const noteTitle = conv.note?.title ?? page?.title ?? "";
  const scopeLabel = (() => {
    if (!conv.scope) return tr("chat.scopeAll");
    if (page && conv.scope === page.folder) return tr("chat.scopeNote");
    return (
      scopes.find((s) => s.slug === conv.scope)?.label ?? tr("chat.scopeNote")
    );
  })();
  const hour = new Date().getHours();
  const greet = tr(
    hour >= 18 || hour < 5 ? "chat.greetEvening" : "chat.greetMorning",
  );
  const recent = chats.slice(0, 3);
  /** Left to download, after a cut one. */
  const dlLeft = Math.max(0, model.bytes - onDisk.partial);
  const showDlCard = route === "download" && dl === "idle" && !dlLater;
  const lastIdx = msgs.length - 1;

  const pct =
    progress && progress.total
      ? Math.min(100, Math.round((100 * progress.loaded) / progress.total))
      : 0;
  const loadingOnly =
    fromCache || pct >= 100 || (!!progress && progress.total < model.bytes / 2);
  const secsLeft = progress && !loadingOnly ? secsLeftRaw : null;
  const progressCard = (
    <DownloadProgress
      tr={tr}
      locale={locale}
      progress={progress}
      pct={pct}
      loadingOnly={loadingOnly}
      secsLeft={secsLeft}
      onCancel={() => {
        stop();
        setLocalModelEnabled(false);
        setDl("idle");
        setWaitingModel(false);
        void refreshRoute();
      }}
    />
  );

  // Who wrote the answer; a tap opens the assistant's settings, where the
  // model is chosen.
  const deviceBadge = (m: ChatMessage) => (
    <button
      type="button"
      className={m.via === "provider" ? "gc-badge gc-badge-prov" : "gc-badge"}
      title={tr("chat.settings")}
      onClick={() => openSettings()}
    >
      {Ic.chip}
      {m.via === "provider"
        ? m.by
          ? tr("chat.byProvider", { who: m.by })
          : tr("chat.byProviderAny")
        : tr(
            m.via === "server"
              ? "chat.byServer"
              : word === "phone"
                ? "chat.byPhone"
                : "chat.byDevice",
          )}
    </button>
  );

  /** A real answer, not one of the chat's own error lines. */
  const answered = (m: ChatMessage) =>
    !m.failed &&
    !m.text.startsWith(tr("chat.errNoAnswer")) &&
    m.text !== tr("chat.errContext") &&
    m.text !== tr("chat.errRate");

  function renderAssistant(m: ChatMessage, i: number) {
    const last = i === lastIdx;
    const writing = last && busy;
    const fb = m.own && !writing ? parseExplainFeedback(m.text) : null;
    const sources = m.sources ?? [];
    return (
      <div className="gc-ai-wrap" key={i} data-i={i}>
        {writing && status && !m.text && (
          <p className="gc-status">
            <ThinkingSprout />
            <span className="gc-shine">{status}</span>
          </p>
        )}
        {writing && waitingModel && (
          <>
            {progressCard}
            <p className="gc-wait">
              <span className="gc-typing" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              {tr("chat.dlWait")}
            </p>
            <p className="gc-fine gc-fine-left">{tr("chat.dlTab")}</p>
          </>
        )}
        {m.text && !m.failed && deviceBadge(m)}
        {fb ? (
          <div className="gc-fb">
            {fb.ok && (
              <div className="gc-fb-ok">
                <b>
                  {Ic.check}
                  {tr("chat.ownOk")}
                </b>
                <div
                  dangerouslySetInnerHTML={{ __html: markdownToHtml(fb.ok) }}
                />
              </div>
            )}
            {fb.missing && (
              <div className="gc-fb-miss">
                <b>
                  {Ic.q}
                  {tr("chat.ownMissing")}
                </b>
                <div
                  dangerouslySetInnerHTML={{
                    __html: markdownToHtml(fb.missing),
                  }}
                />
              </div>
            )}
            {fb.question && (
              <div
                className="gc-fb-q"
                dangerouslySetInnerHTML={{ __html: markdownToHtml(fb.question) }}
              />
            )}
            {section && last && (
              <a
                className="gc-fb-go"
                href={`#${section.id}`}
                onClick={(e) => {
                  if (!isDocked()) return closeChat();
                  e.preventDefault();
                  pageDoc()
                    .getElementById(section.id)
                    ?.scrollIntoView({ behavior: scrollMotion(), block: "start" });
                }}
              >
                {tr("chat.ownReread", { section: section.title })}
                {Ic.chev}
              </a>
            )}
          </div>
        ) : writing ? (
          m.text ? (
            <p className="gc-ai gc-ai-live" aria-live="off">
              {m.text}
              <span className="gc-cur" aria-hidden="true" />
            </p>
          ) : null
        ) : (
          <div
            className="gc-ai"
            aria-live="polite"
            dangerouslySetInnerHTML={{
              __html: markdownToHtml(m.text, {
                math: katexReady() ? katexMath : undefined,
                cite: citeHtml(sources),
              }),
            }}
          />
        )}
        {!writing && sources.length > 0 && (
          <button
            type="button"
            className="gc-srcbtn"
            onClick={() => {
              setSheetSources(sources);
              setSheet("sources");
            }}
          >
            <span className="gc-dots" aria-hidden="true">
              {sources.slice(0, 3).map((s, k) => (
                <b
                  key={s.url}
                  style={{ background: SRC_COLORS[k % SRC_COLORS.length] }}
                >
                  {k + 1}
                </b>
              ))}
            </span>
            {sources.length === 1
              ? tr("chat.sources1")
              : tr("chat.sourcesN", { n: sources.length })}
          </button>
        )}
        {!writing && m.text && !fb && (
          <div className="gc-acts">
            {/* Nothing to copy, rate or read on a line that says why there is
                no answer: only « Réessayer ». */}
            {!m.failed && (
              <>
                <button
                  type="button"
                  onClick={() => copy(i, m.text)}
                  aria-label={tr("chat.copy")}
                  title={copied === i ? tr("chat.copied") : tr("chat.copy")}
                >
                  {copied === i ? Ic.check : Ic.copy}
                </button>
                <button
                  type="button"
                  className={m.rating === 1 ? "on" : ""}
                  onClick={() => rate(i, 1)}
                  aria-label={tr("chat.like")}
                  aria-pressed={m.rating === 1}
                >
                  {Ic.thumb}
                </button>
                <button
                  type="button"
                  className={`gc-down${m.rating === -1 ? " on" : ""}`}
                  onClick={() => rate(i, -1)}
                  aria-label={tr("chat.dislike")}
                  aria-pressed={m.rating === -1}
                >
                  {Ic.thumb}
                </button>
                <button
                  type="button"
                  onClick={() => speak(i, m.text)}
                  aria-label={tr("chat.listen")}
                >
                  {Ic.speak}
                </button>
              </>
            )}
            {last && (
              <button
                type="button"
                onClick={regenerate}
                aria-label={tr("chat.retry")}
              >
                {Ic.redo}
              </button>
            )}
            {!m.failed && (conv.note || sources.length > 0) && (
              <button
                type="button"
                onClick={() => makeCard(i)}
                aria-label={tr("chat.makeCard")}
                title={tr("chat.makeCard")}
              >
                {Ic.cards}
              </button>
            )}
          </div>
        )}
        {last && !busy && m.text && conv.mode === "answer" && !m.own && answered(m) && (
          <div className="gc-chips gc-next">
            <button type="button" onClick={() => send(tr("chat.nextExampleQ"))}>
              {Ic.arrow}
              {tr("chat.nextExample")}
            </button>
            {(() => {
              const q = msgs.slice(0, i).reverse().find((x) => x.role === "user");
              const sec = nextSection(q?.text ?? "", sources);
              return sec ? (
                <button
                  type="button"
                  onClick={() => send(tr("chat.nextSectionQ", { s: sec }))}
                >
                  {Ic.arrow}
                  {tr("chat.nextSection", { s: sec })}
                </button>
              ) : null;
            })()}
            <button
              type="button"
              onClick={() => {
                updateConv((c) => ({ ...c, mode: "socratic" }));
                send(tr("chat.nextQuizQ"), { mode: "socratic", passage: "" });
              }}
            >
              {Ic.arrow}
              {tr("chat.nextQuiz")}
            </button>
          </div>
        )}
        {last && !busy && m.text && conv.mode === "socratic" && (
          <div className="gc-chips">
            {["chat.socDontKnow", "chat.socHint", "chat.socAnswer"].map((k) => (
              <button key={k} type="button" onClick={() => send(tr(k))}>
                {tr(k)}
              </button>
            ))}
          </div>
        )}
        {last && !busy && m.own && m.text && (
          <div className="gc-chips">
            <button
              type="button"
              onClick={() => {
                setPassage(lastPassage(conv.messages));
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
            >
              {tr("chat.ownRetry")}
            </button>
            <button
              type="button"
              onClick={() => {
                const p = lastPassage(conv.messages);
                updateConv((c) => ({ ...c, mode: "socratic" }));
                send(tr("chat.socStart"), { passage: p, mode: "socratic" });
              }}
            >
              {tr("chat.ownToSocratic")}
            </button>
            {conv.note && (
              <button type="button" onClick={() => makeCard(i)}>
                {tr("chat.makeCard")}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const modes = (
    <ModeTabs
      tr={tr}
      mode={conv.mode}
      busy={busy}
      ownAvailable={!!(passage || lastPassage(conv.messages))}
      onMode={(m) => updateConv((c) => ({ ...c, mode: m }))}
    />
  );

  const canSend = !!(input.trim() || (passage && conv.mode !== "own"));
  const notesFound = noteIndex
    ? searchNotes(noteIndex, noteQuery, page?.url ?? "")
    : [];
  const plusBtn = (
    <AttachButton
      tr={tr}
      open={menu === "attach"}
      onToggle={() => {
        setAttachNotes(false);
        setSelShown(lastSel.current);
        setMenu(menu === "attach" ? null : "attach");
      }}
    />
  );
  const attachMenu = menu === "attach" && (
    <AttachMenu
      tr={tr}
      picking={attachNotes}
      query={noteQuery}
      notes={noteIndex}
      found={notesFound}
      onPage={!!page}
      selection={selShown}
      onQuery={setNoteQuery}
      onAttachNote={(n) => void attachNote(n)}
      onAttachSection={attachSection}
      onAttachSelection={attachSelection}
      onPickNote={openNotePicker}
    />
  );
  const composer = (
    <Composer
      tr={tr}
      inputRef={inputRef}
      started={started}
      busy={busy}
      canSend={canSend}
      mode={conv.mode}
      input={input}
      passage={passage}
      passageFrom={passageFrom}
      noteTitle={conv.note ? noteTitle : ""}
      canDictate={canDictate}
      listening={listening}
      attachButton={plusBtn}
      attachMenu={attachMenu}
      onInput={setInput}
      onSubmit={() => {
        if (busy) return stop();
        if (canSend) send(input);
      }}
      onAt={() => {
        setInput("");
        setMenu("attach");
        openNotePicker();
      }}
      onEditLast={() => {
        const last = msgs.map((m) => m.role).lastIndexOf("user");
        if (last < 0) return false;
        startEdit(last);
        return true;
      }}
      onClearPassage={() => {
        setPassage("");
        setPassageFrom("");
      }}
      onRemoveNote={() => updateConv((c) => ({ ...c, note: null, scope: "" }))}
      onDictate={dictate}
    />
  );

  const dlCard = (
    <DownloadOffer
      tr={tr}
      phone={word === "phone"}
      gb={gb}
      kept={onDisk.partial ? fmtMb(onDisk.partial, locale) : ""}
      left={fmtMb(dlLeft, locale)}
      error={dlError}
      onGo={onDisk.partial ? startDownload : openConfirm}
      onLater={() => {
        setDlLater(true);
        try {
          sessionStorage.setItem(DL_LATER_KEY, "1");
        } catch {
          /* ignore */
        }
      }}
    />
  );

  const home = (
    <div className="gc-home">
      <div className="gc-hello">
        <span className="gc-logo">{Ic.sprout}</span>
        <h1>{greet}</h1>
        <p>
          {noteTitle && conv.note
            ? tr("chat.subNote", { note: noteTitle })
            : tr("chat.subAll")}
        </p>
      </div>
      {showDlCard ? (
        dlCard
      ) : dl === "loading" && route !== "nano" ? (
        <div className="gc-home-prog">{progressCard}</div>
      ) : (
        <>
          {recent.length > 0 && (
            <div className="gc-recents">
              <div className="gc-recents-h">
                <span>{tr("chat.resume")}</span>
                <button type="button" onClick={() => setView("history")}>
                  {tr("chat.seeAll")}
                </button>
              </div>
              {recent.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="gc-rc"
                  onClick={() => resume(c)}
                >
                  <span
                    className="gc-rc-dot"
                    style={{
                      background: avColor(
                        c.note?.discipline ?? c.note?.title ?? "",
                      ),
                    }}
                  />
                  <span className="gc-rc-tx">
                    <b>{c.title}</b>
                    <span>
                      {c.note?.title ?? tr("chat.wholeGarden")} ·{" "}
                      {relTime(c.updated, locale)}
                    </span>
                  </span>
                  {Ic.chev}
                </button>
              ))}
            </div>
          )}
          <div className="gc-sugg">
            {(page && conv.note
              ? [
                  ...page.headings
                    .slice(0, 1)
                    .map((h) => ({
                      b: tr("chat.suggestExplain"),
                      s: h,
                      q: `${tr("chat.suggestExplain")} : ${h}`,
                      mode: "answer" as ChatMode,
                    })),
                  {
                    b: tr("chat.suggestQuiz"),
                    s: tr("chat.suggestQuizSub"),
                    q: tr("chat.suggestQuizQ"),
                    mode: "socratic" as ChatMode,
                  },
                ]
              : [
                  {
                    b: tr("chat.suggestSummary"),
                    s: tr("chat.suggestSummarySub"),
                    q: tr("chat.suggestSummaryQ"),
                    mode: "answer" as ChatMode,
                  },
                ]
            ).map((x) => (
              <button
                key={x.q}
                type="button"
                onClick={() => {
                  updateConv((c) => ({ ...c, mode: x.mode }));
                  send(x.q, { mode: x.mode, passage: "" });
                }}
              >
                <b>{x.b}</b>
                <span>{x.s}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );

  const citeTarget = (e: React.SyntheticEvent) =>
    (e.target as Element | null)?.closest?.<HTMLElement>(".gc-cite") ?? null;
  const conversation = (
    <div
      className="gc-conv"
      onClick={(e) => {
        const b = citeTarget(e);
        if (!b) return;
        if (cite && cite.n === Number(b.dataset.n) && cite.i === Number(b.closest<HTMLElement>("[data-i]")?.dataset.i))
          setCite(null);
        else openCite(b);
      }}
      onMouseOver={(e) => {
        const b = citeTarget(e);
        if (b && wide) openCite(b);
      }}
      onMouseOut={(e) => {
        if (citeTarget(e) && wide) closeCiteSoon();
      }}
    >
      {msgs.map((m, i) =>
        m.role === "user" ? (
          editing === i ? (
            <form
              className="gc-edit"
              key={i}
              onSubmit={(e) => {
                e.preventDefault();
                submitEdit();
              }}
            >
              {m.passage && (
                <div className="gc-att">
                  {Ic.doc}
                  {m.passageFrom || tr("chat.passage")}
                </div>
              )}
              <textarea
                autoFocus
                rows={2}
                value={editText}
                maxLength={1000}
                aria-label={tr("chat.editQuestion")}
                onChange={(e) => setEditText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submitEdit();
                  }
                }}
              />
              <div className="gc-btns">
                <button type="button" className="gc-btn sec" onClick={() => setEditing(-1)}>
                  {tr("chat.cancel")}
                </button>
                <button
                  type="submit"
                  className="gc-btn pri"
                  disabled={!editText.trim() && !m.passage}
                >
                  {tr("chat.send")}
                </button>
              </div>
            </form>
          ) : (
            <div className="gc-uwrap" key={i}>
              {!busy && (
                <button
                  type="button"
                  className="gc-uedit"
                  onClick={() => startEdit(i)}
                  aria-label={tr("chat.editQuestion")}
                  title={tr("chat.editQuestion")}
                >
                  {Ic.edit}
                </button>
              )}
              <div className="gc-user">
                {(conv.note || m.passage) && (
                  <div className="gc-att">
                    {Ic.doc}
                    {m.passageFrom ||
                      `${conv.note?.title ?? tr("chat.wholeGarden")}${
                        m.passage ? ` · ${tr("chat.passage")}` : ""
                      }`}
                  </div>
                )}
                {m.passage && (
                  <div className="gc-pq">
                    {m.passage.length > 400
                      ? `${m.passage.slice(0, 400)}…`
                      : m.passage}
                  </div>
                )}
                {m.text}
              </div>
            </div>
          )
        ) : (
          renderAssistant(m, i)
        ),
      )}
    </div>
  );

  const modKey =
    typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
  const topTitle =
    view === "history" ? "" : started ? conv.title : tr("chat.title");

  const showRail = wide && (rail || layout === "wide");
  const moreMenu = menu === "more" && (
    <div className="gc-menu gc-more" role="menu">
      {wide && (
        <>
          <button type="button" role="menuitem" onClick={toggleWide}>
            {layout === "wide" ? Ic.shrink : Ic.expand}
            <span>{tr(layout === "wide" ? "chat.narrow" : "chat.widen")}</span>
          </button>
          {dockable && (
            <button type="button" role="menuitem" onClick={toggleDock}>
              {Ic.dock}
              <span>{tr(docked ? "chat.undock" : "chat.dock")}</span>
              <kbd>{modKey} \</kbd>
            </button>
          )}
          <hr />
        </>
      )}
      <button type="button" role="menuitem" disabled={!started} onClick={startRename}>
        {Ic.edit}
        <span>{tr("chat.rename")}</span>
      </button>
      <button type="button" role="menuitem" disabled={!started} onClick={togglePin}>
        {Ic.pin}
        <span>{tr(conv.pinned ? "chat.unpin" : "chat.pin")}</span>
      </button>
      <hr />
      <button type="button" role="menuitem" disabled={!started} onClick={() => void copyMarkdown()}>
        {Ic.copy}
        <span>{tr("chat.exportCopy")}</span>
      </button>
      <button type="button" role="menuitem" disabled={!started} onClick={downloadMarkdown}>
        {Ic.dl}
        <span>{tr("chat.exportDownload")}</span>
      </button>
      <hr />
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          setMenu(null);
          openSettings();
        }}
      >
        {Ic.gear}
        <span>{tr("chat.settings")}</span>
      </button>
      {wide && (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              setSheet("keys");
            }}
          >
            {Ic.kbd}
            <span>{tr("chat.keys")}</span>
          </button>
        </>
      )}
      <hr />
      <button
        type="button"
        role="menuitem"
        className="gc-danger"
        disabled={!started}
        onClick={deleteCurrent}
      >
        {Ic.trash}
        <span>{tr("chat.deleteConv")}</span>
      </button>
    </div>
  );

  const chatView = (
    <>
      <div className="gc-top">
        <button
          type="button"
          className="gc-ib"
          onClick={closeChat}
          aria-label={tr("chat.close")}
          title={wide ? `${tr("chat.close")} (${modKey} J)` : undefined}
        >
          {wide ? Ic.x : Ic.back}
        </button>
        {wide && layout !== "wide" && (
          <button
            type="button"
            className={rail ? "gc-ib gc-ib-sm on" : "gc-ib gc-ib-sm"}
            onClick={toggleRail}
            aria-pressed={rail}
            aria-label={tr("chat.rail")}
            title={tr("chat.rail")}
          >
            {Ic.side}
          </button>
        )}
        <div className="gc-ttl">
          {renaming ? (
            <input
              className="gc-rename"
              autoFocus
              value={renameText}
              maxLength={200}
              aria-label={tr("chat.rename")}
              onChange={(e) => setRenameText(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitRename();
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setRenaming(false);
                }
              }}
            />
          ) : (
          <button
            type="button"
            onClick={() => setScopeMenu((v) => !v)}
            aria-expanded={scopeMenu}
            aria-haspopup="listbox"
          >
            {conv.pinned && <span className="gc-ttl-pin">{Ic.pin}</span>}
            <span className="gc-ttl-t">{topTitle}</span>
            {Ic.down}
          </button>
          )}
          {scopeMenu && (
            <div
              className="gc-scope"
              role="listbox"
              aria-label={tr("chat.scopeLabel")}
            >
              <p>{tr("chat.scopeLabel")}</p>
              {page && (
                <button
                  type="button"
                  role="option"
                  aria-selected={conv.scope === page.folder}
                  onClick={() => chooseScope(page.folder)}
                >
                  {tr("chat.scopeNote")}
                </button>
              )}
              <button
                type="button"
                role="option"
                aria-selected={!conv.scope}
                onClick={() => chooseScope("")}
              >
                {tr("chat.scopeAll")}
              </button>
              {scopes.map((s) => (
                <button
                  key={s.slug}
                  type="button"
                  role="option"
                  aria-selected={conv.scope === s.slug}
                  onClick={() => chooseScope(s.slug)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}
        </div>
        {wide && dockable && (
          <button
            type="button"
            className={docked ? "gc-ib gc-ib-sm on" : "gc-ib gc-ib-sm"}
            onClick={toggleDock}
            aria-pressed={docked}
            aria-label={tr(docked ? "chat.undock" : "chat.dock")}
            title={`${tr(docked ? "chat.undock" : "chat.dock")} (${modKey} \\)`}
          >
            {Ic.dock}
          </button>
        )}
        <button
          type="button"
          className={menu === "more" ? "gc-ib gc-ib-sm gc-menu-btn on" : "gc-ib gc-ib-sm gc-menu-btn"}
          onClick={() => setMenu(menu === "more" ? null : "more")}
          aria-expanded={menu === "more"}
          aria-haspopup="menu"
          aria-label={tr("chat.more")}
          title={tr("chat.more")}
        >
          {Ic.more}
        </button>
        {!showRail && (
          <button
            type="button"
            className="gc-ib"
            onClick={() => newConversation()}
            aria-label={tr("chat.new")}
            title={wide ? `${tr("chat.new")} (${modKey} ⇧ O)` : tr("chat.new")}
          >
            {Ic.edit}
          </button>
        )}
        {moreMenu}
      </div>
      {(started || conv.mode !== "answer" || passage) && modes}
      {!started && !passage && (
        <p className="gc-scope-hint">
          {tr("chat.searchIn", { scope: scopeLabel })}
        </p>
      )}
      <div className="gc-scroll" ref={scrollRef}>
        {started ? conversation : home}
      </div>
      {composer}
    </>
  );

  const railChats = searchChats(chats, railQuery);
  const deleteChatOf = (c: Conversation, fromRail: boolean) => {
    if (fromRail && c.id === conv.id) newConversation();
    removeChat(c.id);
  };
  const openSettings = () => {
    setView("settings");
    void refreshNano();
  };
  const railView = (
    <ChatRail
      tr={tr}
      modKey={modKey}
      chats={railChats}
      query={railQuery}
      currentId={conv.id}
      pageUrl={page?.url ?? null}
      onQuery={setRailQuery}
      onNew={() => {
        newConversation();
        focusComposer();
      }}
      onResume={resume}
      onDelete={(c) => deleteChatOf(c, true)}
      onSettings={openSettings}
    />
  );

  const citeSrc = cite ? msgs[cite.i]?.sources?.[cite.n - 1] : undefined;
  const citeHere =
    !!citeSrc &&
    (() => {
      try {
        return new URL(citeSrc.url, location.origin).pathname === pageWindow().location.pathname;
      } catch {
        return false;
      }
    })();
  const citePop = citeSrc && cite && (
    <div
      className="gc-cite-pop"
      role="dialog"
      aria-label={citeSrc.title}
      style={
        cite.below
          ? { top: cite.top, left: cite.left }
          : { bottom: cite.top, left: cite.left }
      }
      onMouseEnter={() => window.clearTimeout(citeTimer.current)}
      onMouseLeave={() => wide && closeCiteSoon()}
    >
      <small>
        {cite.n} · {citeSrc.crumb || citeSrc.title}
      </small>
      {citeSrc.excerpt && <q>{citeSrc.excerpt}</q>}
      <button type="button" onClick={() => showSource(citeSrc)}>
        {tr(citeHere ? "chat.showInNote" : docked ? "chat.openBeside" : "chat.openNote")}
        {Ic.arrow}
      </button>
    </div>
  );

  const historyView = (
    <ChatHistory
      tr={tr}
      locale={locale}
      chats={chats}
      onBack={() => setView("chat")}
      onSettings={openSettings}
      onOpenNote={closeChat}
      onResume={resume}
      onDelete={(c) => deleteChatOf(c, false)}
    />
  );

  const downloadedOn = localModelDownloadedOn();
  const settingsView = (
    <ChatSettings
      tr={tr}
      locale={locale}
      route={route}
      nano={nano}
      nanoWhy={nanoWhy}
      phone={word === "phone"}
      model={model}
      onDisk={onDisk}
      downloadedOn={downloadedOn}
      onBack={() => setView("history")}
      onRetryNano={async () => {
        resetNano();
        await refreshNano();
        await refreshRoute();
      }}
      localOn={localOn || dl === "loading"}
      localOk={localOk}
      onToggleLocal={() => {
        if (localOn || dl === "loading") {
          setLocalModelEnabled(false);
          setDl("idle");
        } else if (onDisk.main) setLocalModelEnabled(true);
        else return void openConfirm();
        void refreshOnDisk();
        void refreshRoute();
      }}
      onDelete={async () => {
        await deleteLocalModel();
        void refreshOnDisk();
        void refreshRoute();
        setDl("idle");
        showToast(tr("chat.deleted"));
      }}
    />
  );

  const freeBytes = storage?.free ?? null;
  const usedBytes = storage?.used ?? 0;
  const totalBytes = freeBytes !== null ? freeBytes + usedBytes : 0;
  const noSpace = freeBytes !== null && freeBytes < dlLeft * 1.2;
  const onWifi =
    (navigatorConnection()?.type ?? "") === "wifi" ||
    (navigatorConnection()?.type ?? "") === "ethernet";

  const sheets = sheet && (
    <>
      <div
        className="gc-scrim"
        onClick={() => {
          setSheet(null);
          pendingRef.current = null;
        }}
      />
      <div className="gc-sheet" role="dialog" aria-modal="true">
        <div className="gc-grab" />
        {sheet === "confirm" && (
          <>
            <h2 className="gc-big2">{tr("chat.dlConfirmTitle")}</h2>
            <p className="gc-lead">
              {tr(setupFor ? "chat.dlConfirmTextTranslate" : "chat.dlConfirmText", { n: gb, name: model.name })}
            </p>
            {freeBytes !== null && totalBytes > 0 && (
              <div className="gc-meter">
                <div className="gc-meter-lbl">
                  <span>{tr("chat.dlStorage")}</span>
                  <span>
                    {tr("chat.dlFree", { n: fmtGb(freeBytes, locale) })}
                  </span>
                </div>
                <div className="gc-meter-trk">
                  <i
                    style={{
                      width: `${Math.max(1, (100 * usedBytes) / totalBytes)}%`,
                      background: "var(--rule-strong)",
                    }}
                  />
                  <i
                    style={{
                      width: `${Math.max(2, (100 * model.bytes) / totalBytes)}%`,
                      background: noSpace ? "var(--danger)" : "var(--garden)",
                    }}
                  />
                </div>
                <div className="gc-meter-lbl gc-meter-sub">
                  <span>{tr("chat.dlUsed")}</span>
                  <span className={noSpace ? "gc-red" : "gc-green"}>
                    {tr("chat.dlPlus", { n: gb })}
                  </span>
                </div>
              </div>
            )}
            <div className="gc-cmp">
              <div className="on">
                <b>{tr("chat.dlWith")}</b>
                {tr("chat.dlWithText")}
              </div>
              <div>
                <b>{tr("chat.dlWithout")}</b>
                {tr(
                  word === "phone"
                    ? "chat.dlWithoutPhone"
                    : "chat.dlWithoutDevice",
                )}
              </div>
            </div>
            <div className="gc-btns">
              <button
                type="button"
                className="gc-btn sec"
                onClick={() => {
                  setSheet(null);
                  pendingRef.current = null;
                }}
              >
                {tr("chat.cancel")}
              </button>
              <button
                type="button"
                className="gc-btn pri"
                disabled={noSpace}
                onClick={() => {
                  const then = pendingRef.current;
                  pendingRef.current = null;
                  startDownload();
                  then?.();
                }}
              >
                {onDisk.partial ? tr("chat.dlResume", { n: fmtMb(dlLeft, locale) }) : tr("chat.dlGo", { n: gb })}
              </button>
            </div>
            <p className="gc-fine">
              {noSpace
                ? tr("chat.dlNoSpace", { n: gb })
                : onWifi
                  ? tr("chat.dlOnWifi")
                  : tr("chat.dlKeepReading")}
            </p>
          </>
        )}
        {sheet === "unsupported" && (
          <>
            <h2 className="gc-big2">{tr(setupFor ? "chat.noTitleTranslate" : "chat.noTitle")}</h2>
            <p className="gc-lead">{tr(setupFor ? "chat.noTextTranslate" : "chat.noText")}</p>
            <div className="gc-facts">
              <div>
                {Ic.check}
                <span>
                  <strong>{tr("chat.noIphoneA")}</strong> :{" "}
                  {tr("chat.noIphoneB")}
                </span>
              </div>
              <div>
                {Ic.check}
                <span>
                  <strong>{tr("chat.noOtherA")}</strong> : {tr("chat.noOtherB")}
                </span>
              </div>
              <div>
                {Ic.search}
                <span>{tr("chat.noMeanwhile")}</span>
              </div>
            </div>
            {nanoSetAsideReason() && (
              // Gemini Nano was there but failed in this tab: it can be
              // tried again, or this sheet would be the only way out.
              <p className="gc-fine gc-fine-left">
                {tr("chat.nanoFailed", { why: nanoWhy(nanoSetAsideReason()) })}
              </p>
            )}
            <div className="gc-btns">
              {nanoSetAsideReason() && (
                <button
                  type="button"
                  className="gc-btn sec"
                  onClick={async () => {
                    resetNano();
                    setSheet(null);
                    if ((await refreshRoute()) === "none") return;
                    setPage(readPage());
                    setOpen(true);
                    setView("chat");
                  }}
                >
                  {tr("chat.nanoRetry")}
                </button>
              )}
              {/* Nothing on this device: the reader's own provider still
                  can (a key on a phone, Ollama on a computer). */}
              <button
                type="button"
                className="gc-btn sec"
                onClick={() => {
                  setSheet(null);
                  setPage(readPage());
                  setOpen(true);
                  openSettings();
                }}
              >
                {tr("chat.provUse")}
              </button>
              <button
                type="button"
                className="gc-btn pri"
                onClick={() => setSheet(null)}
              >
                {tr("chat.ok")}
              </button>
            </div>
          </>
        )}
        {sheet === "keys" && (
          <>
            <h2 className="gc-sheet-h">{tr("chat.keys")}</h2>
            <dl className="gc-keys">
              {(
                [
                  [`${modKey} J`, "chat.keyToggle"],
                  [`${modKey} ⇧ O`, "chat.keyNew"],
                  [`${modKey} \\`, "chat.keyDock"],
                  ["↑", "chat.keyEdit"],
                  ["@", "chat.keyAttach"],
                  ["⇧ ↵", "chat.keyLine"],
                  [tr("chat.escKey"), "chat.keyEsc"],
                ] as const
              ).map(([k, label]) => (
                <div key={label}>
                  <dt>{tr(label)}</dt>
                  <dd>
                    <kbd>{k}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
            <div className="gc-btns">
              <button type="button" className="gc-btn pri" onClick={() => setSheet(null)}>
                {tr("chat.ok")}
              </button>
            </div>
          </>
        )}
        {sheet === "sources" && (
          <>
            <h2 className="gc-sheet-h">
              {tr("chat.sourcesTitle")}
              <span>
                {sheetSources.length === 1
                  ? tr("chat.sources1")
                  : tr("chat.sourcesCount", { n: sheetSources.length })}
              </span>
            </h2>
            {sheetSources.map((s, k) => (
              <a
                className="gc-src"
                key={s.url}
                href={s.url}
                onClick={(e) => {
                  e.preventDefault();
                  setSheet(null);
                  showSource(s);
                }}
              >
                <span
                  className="gc-src-n"
                  style={{ background: SRC_COLORS[k % SRC_COLORS.length] }}
                >
                  {k + 1}
                </span>
                <span>
                  {s.crumb && s.crumb !== s.title && <small>{s.crumb}</small>}
                  <b>{s.title}</b>
                  {s.excerpt && (
                    <span className="gc-src-q">« {s.excerpt} »</span>
                  )}
                </span>
              </a>
            ))}
          </>
        )}
        {sheet === "card" && card && (
          <>
            <h2 className="gc-sheet-h">
              {tr("chat.cardTitle")}
              <span>{card.title}</span>
            </h2>
            {card.writing ? (
              <p className="gc-wait">
                <span className="gc-typing" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                {tr("chat.cardWriting")}
              </p>
            ) : (
              <>
                <label className="gc-fld">
                  <small>{tr("chat.cardFront")}</small>
                  <textarea
                    value={card.front}
                    rows={2}
                    onChange={(e) =>
                      setCard({ ...card, front: e.target.value })
                    }
                  />
                </label>
                <label className="gc-fld">
                  <small>{tr("chat.cardBack")}</small>
                  <textarea
                    value={card.back}
                    rows={3}
                    onChange={(e) => setCard({ ...card, back: e.target.value })}
                  />
                </label>
                <p className="gc-fine gc-fine-left">
                  {tr(
                    word === "phone"
                      ? "chat.cardHintPhone"
                      : "chat.cardHintDevice",
                  )}
                </p>
              </>
            )}
            <div className="gc-btns">
              <button
                type="button"
                className="gc-btn sec"
                onClick={() => {
                  setSheet(null);
                  setCard(null);
                }}
              >
                {tr("chat.cancel")}
              </button>
              <button
                type="button"
                className="gc-btn pri"
                disabled={card.writing}
                onClick={addCard}
              >
                {tr("chat.cardAdd")}
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );

  return (
    <>
      {!open && (onNote || !!page) && (
        <button
          type="button"
          className="gk-pinned-trigger gc-trigger"
          onClick={async () => {
            if (passive) {
              // The page beside the chat: its bar focuses the chat up there.
              const top = window.parent as typeof window;
              top.dispatchEvent(new top.CustomEvent("gk:chat-focus"));
              return;
            }
            if (await openChat()) newConversation();
          }}
        >
          <span className="gc-trigger-ic">{Ic.sprout}</span>
          <span className="gk-pinned-trigger-label">{tr("askAi.trigger")}</span>
        </button>
      )}
      {open && (
        <section
          ref={sectionRef}
          className={[
            "gc",
            wide && layout === "wide" ? "gc-l-wide" : "",
            docked ? "gc-l-dock" : "",
            showRail ? "gc-has-rail" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          style={
            wide && panelW && layout !== "wide"
              ? ({ "--gc-w": `${panelW}px` } as React.CSSProperties)
              : undefined
          }
          aria-label={tr("home.askLabel")}
        >
          {wide && layout !== "wide" && (
            <div
              className="gc-resize"
              role="separator"
              aria-orientation="vertical"
              aria-label={tr("chat.resize")}
              onPointerDown={startResize}
              onDoubleClick={() => {
                setPanelW(0);
                lsSet(WIDTH_KEY, "");
              }}
            />
          )}
          {showRail && railView}
          <div className="gc-main" ref={mainRef}>
            {view === "chat"
              ? chatView
              : view === "history"
                ? historyView
                : settingsView}
            {cite && citePop}
          </div>
          {toast && (
            <div className="gc-toast glass" role="status">
              {Ic.check}
              {toast}
            </div>
          )}
          {sheets}
        </section>
      )}
      {!open && sheets && <div className="gc gc-sheets-only">{sheets}</div>}
      {!open && toast && (
        <div className="gc-toast gc-toast-page glass" role="status">
          {Ic.check}
          {toast}
        </div>
      )}
    </>
  );
}
