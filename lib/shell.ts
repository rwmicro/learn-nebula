// The shell of the training terminal (/terminal/): a small bash over the file
// system of lib/shell-fs.ts. Quotes, variables, `$(…)`, braces, globs, pipes,
// redirections, `;` `&&` `||`, subshells. What it doesn't know it says
// (`Unsupported`, shown in the reader's language by the page) instead of
// answering something a real machine wouldn't.

import { COMMANDS, NOT_SIMULATED, readsTty } from "./shell-commands";
import { EACCES, EISDIR, ENOENT, FsError, USERS, joinPath, type Fs, type Inode, type Who } from "./shell-fs";

/** Something real that this terminal doesn't simulate; `key` is the
 *  `terminal.no_<key>` message. */
export class Unsupported extends Error {
  constructor(
    public key: "option" | "command" | "editor" | "syntax" | "stdin" | "program",
    public vars: Record<string, string> = {},
  ) {
    super(key);
  }
}
class SyntaxErr extends Error {}
class Incomplete extends Error {}

export type Chunk = { s: string; err?: boolean } | { note: Unsupported["key"]; vars: Record<string, string> };

export interface Session extends Who {
  vars: Record<string, string>;
  /** `$?` */
  status: number;
}

/** What a command gets: its arguments, its streams, the session it runs in. */
export interface Ctx {
  sh: Shell;
  fs: Fs;
  me: Session;
  args: string[];
  /** null: the keyboard. */
  stdin: string | null;
  /** stdout is the terminal (colours, columns). */
  tty: boolean;
  out(s: string): void;
  err(s: string): void;
}

interface Sink {
  write(s: string): void;
  tty: boolean;
}

// ------------------------------------------------------------------- syntax

/** A character (quoted or not) or an expansion. */
type Atom = { c: string; q: boolean } | { v: string; q: boolean } | { sub: string; q: boolean };
type Word = Atom[];
type Redir = { fd: number; op: ">" | ">>" | "<" | ">&"; to: Word };
type Simple = { kind: "simple"; assigns: [string, Word][]; words: Word[]; redirs: Redir[] };
type Group = { kind: "sub"; body: List; redirs: Redir[] };
type Pipeline = { neg: boolean; cmds: (Simple | Group)[] };
type List = { join: "&&" | "||" | ";"; line: Pipeline }[];
type Token = { op: string; fd?: number } | { word: Word; plain: string | null };

const isOp = (t: Token | undefined, ...ops: string[]) => !!t && "op" in t && ops.includes(t.op);
const RESERVED = new Set(["for", "while", "until", "if", "case", "function", "select", "{", "[["]);

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t") {
      i++;
      continue;
    }
    if (c === "#") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === "\n") {
      out.push({ op: ";" });
      i++;
      continue;
    }
    const redir = src.slice(i).match(/^(?:&>>?|(\d?)(<<|>>|>&|<|>))/);
    if (redir) {
      const op = redir[0].replace(/^\d/, "");
      if (op === "<<") throw new Unsupported("syntax", { what: "<<" });
      out.push({ op, fd: redir[1] ? Number(redir[1]) : op === "<" ? 0 : 1 });
      i += redir[0].length;
      continue;
    }
    const op = src.slice(i).match(/^(?:&&|\|\||\|&|[|;&()])/);
    if (op) {
      if (op[0] === "&" || op[0] === "|&") throw new Unsupported("syntax", { what: op[0] });
      out.push({ op: op[0] });
      i += op[0].length;
      continue;
    }
    const w = readWord(src, i);
    out.push({ word: w.word, plain: w.word.every((a) => "c" in a && !a.q) ? w.word.map((a) => (a as { c: string }).c).join("") : null });
    i = w.end;
  }
  return out;
}

/** `$…` or a backquoted command at `i`. */
function readDollar(src: string, i: number, q: boolean): { atom: Atom; end: number } | null {
  if (src[i] === "`") {
    const end = src.indexOf("`", i + 1);
    if (end < 0) throw new Incomplete();
    return { atom: { sub: src.slice(i + 1, end), q }, end: end + 1 };
  }
  if (src.startsWith("$((", i)) throw new Unsupported("syntax", { what: "$((…))" });
  if (src[i + 1] === "(") {
    let depth = 1;
    let j = i + 2;
    let quote = "";
    for (; j < src.length && depth; j++) {
      const c = src[j];
      if (quote) {
        if (c === "\\" && quote === '"') j++;
        else if (c === quote) quote = "";
      } else if (c === "\\") j++;
      else if (c === "'" || c === '"') quote = c;
      else if (c === "(") depth++;
      else if (c === ")") depth--;
    }
    if (depth) throw new Incomplete();
    return { atom: { sub: src.slice(i + 2, j - 1), q }, end: j };
  }
  const m = src.slice(i).match(/^\$(?:([A-Za-z_]\w*|[?$#])|\{([A-Za-z_]\w*|\?)\})/);
  if (m) return { atom: { v: m[1] ?? m[2], q }, end: i + m[0].length };
  if (src[i + 1] === "{") throw new Unsupported("syntax", { what: "${…}" });
  return null;
}

function readWord(src: string, i: number): { word: Word; end: number } {
  const word: Word = [];
  while (i < src.length) {
    const c = src[i];
    if (/[\s|;&()<>]/.test(c)) break;
    if (c === "\\") {
      if (i + 1 >= src.length) throw new Incomplete();
      if (src[i + 1] !== "\n") word.push({ c: src[i + 1], q: true });
      i += 2;
    } else if (c === "'") {
      const end = src.indexOf("'", i + 1);
      if (end < 0) throw new Incomplete();
      // An empty quoted atom: `''` is an argument too.
      word.push({ c: "", q: true }, ...Array.from(src.slice(i + 1, end), (x) => ({ c: x, q: true })));
      i = end + 1;
    } else if (c === '"') {
      word.push({ c: "", q: true });
      i++;
      for (;;) {
        if (i >= src.length) throw new Incomplete();
        const d = src[i];
        if (d === '"') break;
        if (d === "\\" && /["\\$`\n]/.test(src[i + 1] ?? "")) {
          if (src[i + 1] !== "\n") word.push({ c: src[i + 1], q: true });
          i += 2;
          continue;
        }
        const x = d === "$" || d === "`" ? readDollar(src, i, true) : null;
        if (x) {
          word.push(x.atom);
          i = x.end;
        } else {
          word.push({ c: d, q: true });
          i++;
        }
      }
      i++;
    } else {
      const x = c === "$" || c === "`" ? readDollar(src, i, false) : null;
      if (x) {
        word.push(x.atom);
        i = x.end;
      } else {
        word.push({ c, q: false });
        i++;
      }
    }
  }
  return { word, end: i };
}

function parse(src: string): List {
  const toks = tokenize(src);
  let i = 0;
  const unexpected = (): never => {
    const t = toks[i];
    if (!t) throw new SyntaxErr("newline");
    throw new SyntaxErr("op" in t ? t.op : (t.plain ?? "word"));
  };
  const redirs = (into: Redir[]): boolean => {
    const t = toks[i];
    if (!isOp(t, ">", ">>", "<", ">&", "&>", "&>>")) return false;
    const { op, fd = 1 } = t as { op: string; fd?: number };
    const to = toks[i + 1];
    if (!to || !("word" in to)) {
      i++;
      unexpected();
    }
    const word = (to as { word: Word }).word;
    i += 2;
    if (op.startsWith("&")) {
      into.push({ fd: 1, op: op.slice(1) as ">", to: word }, { fd: 2, op: ">&", to: [{ c: "1", q: false }] });
    } else into.push({ fd, op: op as Redir["op"], to: word });
    return true;
  };
  const command = (): Simple | Group => {
    if (isOp(toks[i], "(")) {
      i++;
      const body = list(true);
      if (!isOp(toks[i], ")")) {
        if (!toks[i]) throw new Incomplete();
        unexpected();
      }
      i++;
      const g: Group = { kind: "sub", body, redirs: [] };
      while (redirs(g.redirs));
      return g;
    }
    const s: Simple = { kind: "simple", assigns: [], words: [], redirs: [] };
    for (;;) {
      if (redirs(s.redirs)) continue;
      const t = toks[i];
      if (!t || !("word" in t)) break;
      if (!s.words.length) {
        if (t.plain && RESERVED.has(t.plain)) throw new Unsupported("syntax", { what: t.plain });
        const eq = t.word.findIndex((a) => "c" in a && a.c === "=" && !a.q);
        const name = eq > 0 ? t.word.slice(0, eq).map((a) => ("c" in a && !a.q ? a.c : "-")).join("") : "";
        if (/^[A-Za-z_]\w*$/.test(name)) {
          s.assigns.push([name, t.word.slice(eq + 1)]);
          i++;
          continue;
        }
      }
      s.words.push(t.word);
      i++;
    }
    if (!s.words.length && !s.assigns.length && !s.redirs.length) {
      if (!toks[i]) throw new Incomplete();
      unexpected();
    }
    return s;
  };
  const list = (inner: boolean): List => {
    const out: List = [];
    let join: List[number]["join"] = ";";
    for (;;) {
      // An empty command is fine after a newline, and at the end of a list.
      while (join === ";" && isOp(toks[i], ";")) i++;
      if (!toks[i]) {
        if (join !== ";") throw new Incomplete();
        break;
      }
      if (inner && isOp(toks[i], ")")) break;
      const line: Pipeline = { neg: false, cmds: [] };
      const first = toks[i];
      if ("word" in first && first.plain === "!") {
        line.neg = true;
        i++;
      }
      line.cmds.push(command());
      while (isOp(toks[i], "|")) {
        i++;
        line.cmds.push(command());
      }
      out.push({ join, line });
      if (!toks[i]) break;
      if (isOp(toks[i], ";", "&&", "||")) join = (toks[i++] as { op: string }).op as typeof join;
      else if (inner && isOp(toks[i], ")")) break;
      else unexpected();
    }
    return out;
  };
  if (isOp(toks[0], ";") && src.trimStart().startsWith(";")) unexpected();
  return list(false);
}

// --------------------------------------------------------------- expansions

const plainChar = (a: Atom | undefined, c: string) => !!a && "c" in a && !a.q && a.c === c;

/** `{a,b}` and `{1..3}`, before anything else, like bash. */
function braces(w: Word): Word[] {
  for (let i = 0; i < w.length; i++) {
    if (!plainChar(w[i], "{")) continue;
    let depth = 0;
    const cuts = [i];
    let end = -1;
    for (let j = i; j < w.length; j++) {
      if (plainChar(w[j], "{")) depth++;
      else if (plainChar(w[j], "}") && --depth === 0) {
        end = j;
        break;
      } else if (depth === 1 && plainChar(w[j], ",")) cuts.push(j);
    }
    if (end < 0) continue;
    const pre = w.slice(0, i);
    const post = braces(w.slice(end + 1));
    let alts: Word[];
    if (cuts.length > 1) {
      cuts.push(end);
      alts = cuts.slice(1).flatMap((c, k) => braces(w.slice(cuts[k] + 1, c)));
    } else {
      const text = w.slice(i + 1, end).map((a) => ("c" in a ? a.c : "$")).join("");
      const r = text.match(/^(-?\d+)\.\.(-?\d+)$/);
      const l = text.match(/^([a-zA-Z])\.\.([a-zA-Z])$/);
      if (!r && !l) continue;
      const a = r ? Number(r[1]) : l![1].charCodeAt(0);
      const b = r ? Number(r[2]) : l![2].charCodeAt(0);
      if (Math.abs(b - a) > 2000) continue;
      const width = r && /^-?0\d/.test(r[1]) ? r[1].length : 0;
      alts = Array.from({ length: Math.abs(b - a) + 1 }, (_, k) => {
        const v = a <= b ? a + k : a - k;
        return Array.from(r ? String(v).padStart(width, "0") : String.fromCharCode(v), (c) => ({ c, q: false }));
      });
    }
    return alts.flatMap((m) => post.map((p) => [...pre, ...m, ...p]));
  }
  return [w];
}

/** A glob as a RegExp source, one path segment long. */
export function globSource(atoms: { c: string; q: boolean }[]): string {
  let s = "";
  for (let i = 0; i < atoms.length; i++) {
    const { c, q } = atoms[i];
    if (!q && c === "*") s += "[^/]*";
    else if (!q && c === "?") s += "[^/]";
    else if (!q && c === "[") {
      let j = i + 1;
      if (atoms[j] && /[!^]/.test(atoms[j].c)) j++;
      if (atoms[j]?.c === "]") j++;
      while (j < atoms.length && atoms[j].c !== "]") j++;
      if (j >= atoms.length) s += "\\[";
      else {
        const body = atoms.slice(i + 1, j).map((a) => a.c).join("");
        s += `[${body.replace(/^!/, "^").replace(/\\/g, "\\\\").replace(/\[:(\w+):\]/g, (_, n) => POSIX[n] ?? "")}]`;
        i = j;
      }
    } else s += c.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
  }
  return s;
}
export const globRe = (pattern: string, flags = "") => {
  const atoms: { c: string; q: boolean }[] = [];
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === "\\" && i + 1 < pattern.length) atoms.push({ c: pattern[++i], q: true });
    else atoms.push({ c: pattern[i], q: false });
  }
  // find -name lets `*` match a slash; a name has none, a -path does.
  return new RegExp(`^${globSource(atoms).replace(/\[\^\/\]/g, "[^]")}$`, flags);
};
export const POSIX: Record<string, string> = {
  alpha: "a-zA-Z",
  digit: "0-9",
  alnum: "a-zA-Z0-9",
  space: "\\s",
  upper: "A-Z",
  lower: "a-z",
  punct: "!-\\/:-@\\[-`{-~",
};

// -------------------------------------------------------------------- shell

export const HOSTNAME = "jardin";

export function newSession(user: string, cwd = USERS[user].home): Session {
  return { user, cwd, umask: 0o022, vars: { HOME: USERS[user].home, USER: user, SHELL: "/bin/bash" }, status: 0 };
}

export class Shell {
  /** The shells open one inside the other: `sudo -i` adds one, `exit`
   *  closes it. */
  stack: Session[];
  history: string[] = [];
  /** Set by `clear`. */
  cleared = false;
  cols = 80;
  private chunks: Chunk[] = [];
  private depth = 0;

  constructor(
    public fs: Fs,
    user = "etudiant",
  ) {
    this.stack = [newSession(user)];
  }

  get me(): Session {
    return this.stack[this.stack.length - 1];
  }

  prompt(): string {
    const { user, cwd, vars } = this.me;
    const home = vars.HOME;
    const dir = cwd === home ? "~" : cwd.startsWith(`${home}/`) ? `~${cwd.slice(home.length)}` : cwd;
    return `${user}@${HOSTNAME}:${dir}${user === "root" ? "#" : "$"} `;
  }

  /** Runs what was typed. `incomplete`: an open quote or a dangling `|`, bash
   *  would show `> ` and wait for the rest. `cols`: the screen's width, in characters. */
  run(line: string, cols = 80): { chunks: Chunk[]; incomplete?: boolean; line: string } {
    this.chunks = [];
    this.cleared = false;
    this.cols = cols;
    if (/!!/.test(line) && this.history.length) {
      line = line.replace(/!!/g, () => this.history[this.history.length - 1]);
      this.chunks.push({ s: `${line}\n` });
    }
    const me = this.me;
    try {
      const list = parse(line);
      if (line.trim()) this.history.push(line);
      this.exec(list, me, this.screen(false), this.screen(true), null);
    } catch (e) {
      if (e instanceof Incomplete) return { chunks: [], incomplete: true, line };
      if (line.trim()) this.history.push(line);
      me.status = 2;
      if (e instanceof Unsupported) this.chunks.push({ note: e.key, vars: e.vars });
      else if (e instanceof SyntaxErr)
        this.chunks.push({ s: `bash: syntax error near unexpected token \`${e.message}'\n`, err: true });
      else throw e;
    }
    return { chunks: this.chunks, line };
  }

  private screen(err: boolean): Sink {
    return {
      tty: true,
      write: (s) => {
        const last = this.chunks[this.chunks.length - 1];
        if (last && "s" in last && !!last.err === err) last.s += s;
        else if (s) this.chunks.push(err ? { s, err } : { s });
      },
    };
  }

  /** `sh -c`, `$(…)`: a script in a session of its own. */
  script(src: string, me: Session, out: Sink, err: Sink, stdin: string | null): number {
    if (++this.depth > 20) {
      this.depth = 0;
      throw new Unsupported("syntax", { what: "$(…)" });
    }
    try {
      return this.exec(parse(src), me, out, err, stdin);
    } catch (e) {
      if (!(e instanceof Incomplete || e instanceof SyntaxErr)) throw e;
      err.write(`bash: -c: line 1: syntax error near unexpected token \`${e.message || "newline"}'\n`);
      return 2;
    } finally {
      this.depth--;
    }
  }

  private exec(list: List, me: Session, out: Sink, err: Sink, stdin: string | null): number {
    for (const { join, line } of list) {
      if ((join === "&&" && me.status !== 0) || (join === "||" && me.status === 0)) continue;
      let input = stdin;
      let code = 0;
      line.cmds.forEach((cmd, k) => {
        const last = k === line.cmds.length - 1;
        let buf = "";
        const to: Sink = last ? out : { tty: false, write: (s) => void (buf += s) };
        // Each side of a pipe is a subshell: `cd x | cat` moves nobody.
        const who = line.cmds.length > 1 || cmd.kind === "sub" ? { ...me, vars: { ...me.vars } } : me;
        code = this.command(cmd, who, to, err, input);
        input = buf;
      });
      me.status = line.neg ? Number(code === 0) : code;
    }
    return me.status;
  }

  private command(cmd: Simple | Group, me: Session, out: Sink, err: Sink, stdin: string | null): number {
    const fds: Record<number, Sink> = { 1: out, 2: err };
    const words = cmd.kind === "simple" ? cmd.words.flatMap((w) => this.expand(w, me, err)) : [];
    for (const r of cmd.redirs) {
      const to = this.expand(r.to, me, err);
      const name = to[0] ?? "";
      if (to.length !== 1) {
        fds[2].write(`bash: ${r.to.map((a) => ("c" in a ? a.c : "$")).join("")}: ambiguous redirect\n`);
        return 1;
      }
      if (r.op === ">&") {
        if (!fds[Number(name)]) {
          fds[2].write(`bash: ${name}: Bad file descriptor\n`);
          return 1;
        }
        fds[r.fd] = fds[Number(name)];
        continue;
      }
      try {
        if (r.op === "<") stdin = this.fs.read(name, me);
        else if (name === "/dev/null") fds[r.fd] = { tty: false, write: () => {} };
        else {
          const n = this.fs.openWrite(name, me, r.op === ">>");
          fds[r.fd] = { tty: false, write: (s) => this.append(n, s) };
        }
      } catch (e) {
        if (!(e instanceof FsError)) throw e;
        // The shell opens the file, with the shell's rights: `sudo echo x >
        // /etc/y` fails here, before sudo even starts.
        fds[2].write(`bash: ${name}: ${e.message}\n`);
        return 1;
      }
    }
    if (cmd.kind === "sub") return this.exec(cmd.body, me, fds[1], fds[2], stdin);
    const values = cmd.assigns.map(([k, w]) => [k, this.expandOne(w, me, err)] as const);
    if (!words.length) {
      for (const [k, v] of values) me.vars[k] = v;
      return 0;
    }
    return this.call(words, me, fds[1], fds[2], stdin, false);
  }

  private append(n: Inode, s: string) {
    n.data += s;
    n.mtime = this.fs.now();
  }

  /** Runs one command. `external`: started by another program (sudo, find
   *  -exec, xargs), which knows nothing of the shell's builtins. */
  call(argv: string[], me: Session, out: Sink, err: Sink, stdin: string | null, external: boolean | string): number {
    let name = argv[0];
    const by = typeof external === "string" ? external : "bash";
    if (name.includes("/")) {
      const n = this.fs.peek(name, me);
      const base = name.slice(name.lastIndexOf("/") + 1);
      if (COMMANDS[base] && /^\/(usr\/)?s?bin\/[^/]+$/.test(name)) name = base;
      else {
        if (!n) err.write(`${by}: ${name}: ${ENOENT}\n`);
        else if (n.kind === "d") err.write(`${by}: ${name}: ${EISDIR}\n`);
        else if (!this.fs.can(n, me.user, 1)) err.write(`${by}: ${name}: ${EACCES}\n`);
        else throw new Unsupported("program", { cmd: name });
        return n ? 126 : 127;
      }
    }
    const cmd = COMMANDS[name];
    if (!cmd || (external && cmd.builtin)) {
      if (!cmd && NOT_SIMULATED.has(name)) throw new Unsupported("command", { cmd: name });
      if (/^(n?vim?|nano|emacs|ed|less|more)$/.test(name)) throw new Unsupported("editor", { cmd: name });
      if (by === "bash") err.write(`bash: ${name}: command not found\n`);
      else if (by === "sudo") err.write(`sudo: ${name}: command not found\n`);
      else err.write(`${by}: ‘${name}’: ${ENOENT}\n`);
      return 127;
    }
    if (argv.length === 2 && argv[1] === "--help" && cmd.usage) {
      out.write(`Usage: ${cmd.usage.join("\n       ")}\n`);
      return 0;
    }
    const ctx: Ctx = {
      sh: this,
      fs: this.fs,
      me,
      args: argv.slice(1),
      stdin,
      tty: out.tty,
      out: (s) => out.write(s),
      err: (s) => err.write(s),
    };
    if (stdin === null && readsTty(name, ctx.args)) throw new Unsupported("stdin", { cmd: name });
    return cmd.run(ctx) ?? 0;
  }

  // ------------------------------------------------------------- expansions

  private value(a: Atom, me: Session, err: Sink): string {
    if ("c" in a) return a.c;
    if ("v" in a) {
      if (a.v === "?") return String(me.status);
      if (a.v === "$") return "1042";
      if (a.v === "#") return "0";
      if (a.v === "PWD") return me.cwd;
      return Object.hasOwn(me.vars, a.v) ? me.vars[a.v] : "";
    }
    let buf = "";
    const sub = { ...me, vars: { ...me.vars } };
    this.script(a.sub, sub, { tty: false, write: (s) => void (buf += s) }, err, null);
    return buf.replace(/\n+$/, "");
  }

  private tilde(w: Word, me: Session): Word {
    if (!plainChar(w[0], "~")) return w;
    let end = w.findIndex((a) => plainChar(a, "/"));
    if (end < 0) end = w.length;
    const who = w.slice(1, end).map((a) => ("c" in a && !a.q ? a.c : "/")).join("");
    const home = who ? USERS[who]?.home : me.vars.HOME;
    return home ? [...Array.from(home, (c) => ({ c, q: true })), ...w.slice(end)] : w;
  }

  private expandOne(w: Word, me: Session, err: Sink): string {
    return this.tilde(w, me).map((a) => this.value(a, me, err)).join("");
  }

  private expand(word: Word, me: Session, err: Sink): string[] {
    return braces(word).flatMap((b) => {
      const fields: { c: string; q: boolean }[][] = [];
      let cur: { c: string; q: boolean }[] | null = null;
      for (const a of this.tilde(b, me)) {
        if ("c" in a) (cur ??= []).push(a);
        else if (a.q) (cur ??= []).push({ c: "", q: true }, ...Array.from(this.value(a, me, err), (c) => ({ c, q: true })));
        else
          // Unquoted: cut at the blanks.
          for (const c of this.value(a, me, err)) {
            if (/\s/.test(c)) {
              if (cur) fields.push(cur);
              cur = null;
            } else (cur ??= []).push({ c, q: false });
          }
      }
      if (cur) fields.push(cur);
      return fields.flatMap((f) => {
        const text = f.map((a) => a.c).join("");
        if (!f.some((a) => !a.q && /[*?[]/.test(a.c))) return [text];
        const hits = this.glob(f, me);
        return hits.length ? hits : [text];
      });
    });
  }

  private glob(f: { c: string; q: boolean }[], me: Session): string[] {
    const segs: { c: string; q: boolean }[][] = [[]];
    for (const a of f) {
      if (a.c === "/") segs.push([]);
      else segs[segs.length - 1].push(a);
    }
    const abs = segs.length > 1 && !segs[0].map((a) => a.c).join("");
    let found = [abs ? "/" : ""];
    const list = segs.slice(abs ? 1 : 0);
    list.forEach((seg, k) => {
      const text = seg.map((a) => a.c).join("");
      const last = k === list.length - 1;
      const magic = seg.some((a) => !a.q && /[*?[]/.test(a.c));
      found = found.flatMap((base) => {
        const at = (n: string) => (base ? joinPath(base, n) : n);
        if (!text) return last ? [`${base}/`] : [base];
        if (!magic) return this.fs.peek(at(text), me, !last) ? [at(text)] : [];
        const dir = this.fs.peek(base || ".", me);
        if (dir?.kind !== "d" || !this.fs.can(dir, me.user, 4)) return [];
        let re: RegExp;
        try {
          re = new RegExp(`^${globSource(seg)}$`);
        } catch {
          return [];
        }
        return [...dir.entries.keys()]
          .filter((n) => re.test(n) && (text[0] === "." || n[0] !== "."))
          .filter((n) => last || this.fs.peek(at(n), me)?.kind === "d")
          .map(at);
      });
    });
    return found.sort(byName);
  }

  // -------------------------------------------------------------- completion

  /** Tab: the line completed as far as it can be, and the choices when there
   *  are several. */
  complete(line: string): { line: string; choices: string[] } {
    const m = line.match(/(?:\\.|[^\s|;&<>()\\])*\\?$/)!;
    const head = line.slice(0, m.index);
    const word = m[0].replace(/\\(.)/g, "$1");
    const first = /(^|[|;&(]|\bsudo|\b-exec)\s*$/.test(head) && !word.includes("/");
    let base = "";
    let names: string[];
    if (first) names = Object.keys(COMMANDS).filter((n) => n.startsWith(word) && n !== "[");
    else {
      const cut = word.lastIndexOf("/") + 1;
      base = word.slice(0, cut);
      const stub = word.slice(cut);
      const dir = base.replace(/^~(?=\/)/, this.me.vars.HOME);
      const n = this.fs.peek(dir || ".", this.me);
      if (n?.kind !== "d" || !this.fs.can(n, this.me.user, 4)) return { line, choices: [] };
      names = [...n.entries.keys()]
        .filter((x) => x.startsWith(stub) && (stub || x[0] !== "."))
        .map((x) => (this.fs.peek(joinPath(dir || ".", x), this.me)?.kind === "d" ? `${x}/` : x));
    }
    names.sort(byName);
    if (!names.length) return { line, choices: [] };
    let common = names[0];
    for (const n of names) while (!n.startsWith(common)) common = common.slice(0, -1);
    const esc = (base + common).replace(/[ '"\\$*?()[\]&|;<>]/g, "\\$&");
    const done = names.length === 1 && !common.endsWith("/") ? " " : "";
    return { line: head + esc + done, choices: names.length > 1 ? names : [] };
  }
}

/** The order of `ls` in a UTF-8 locale: case and leading dots don't count. */
export const byName = (a: string, b: string) => {
  const k = (s: string) => s.replace(/^[./]+/, "").toLowerCase();
  return k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : a < b ? -1 : a > b ? 1 : 0;
};
