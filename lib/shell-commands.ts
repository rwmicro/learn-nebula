// The commands of the training terminal (/terminal/), written after GNU
// coreutils, findutils, grep, acl and e2fsprogs: same options, same messages.
// An option that exists on a real machine but not here raises Unsupported, so
// the reader never learns a wrong answer from it.

import {
  EISDIR,
  EEXIST,
  ENOENT,
  ENOTDIR,
  EPERM,
  EACCES,
  FsError,
  GROUPS,
  USERS,
  basename,
  cloneAcl,
  dirname,
  joinPath,
  modeString,
  normalize,
  parseMode,
  rwx,
  sizeOf,
  type Acl,
  type Inode,
} from "./shell-fs";
import { POSIX, Unsupported, byName, globRe, newSession, type Ctx } from "./shell";

export interface Command {
  run(c: Ctx): number | void;
  /** Part of the shell: sudo and `find -exec` don't have it. */
  builtin?: boolean;
  /** What is simulated, for `help` and `man`. */
  usage?: string[];
}

/** Real commands this terminal knows by name only. */
export const NOT_SIMULATED = new Set(
  (
    "apt apt-get dpkg dnf yum rpm snap systemctl service journalctl useradd usermod userdel groupadd gpasswd passwd adduser " +
    "ssh scp rsync curl wget ping ip ss netstat mount umount lsblk fdisk mkfs df du free top htop ps kill crontab " +
    "tar gzip gunzip zip unzip bzip2 xz sed tr diff cmp file dd python3 python perl git docker visudo locate watch " +
    "sleep date cal tree split paste join install mktemp getfattr setfattr lsof namei truncate shred realpath nl tac rev column"
  ).split(" "),
);

class Usage extends Error {}

/** getopt: the letters in `letters` (one followed by `:` takes a value) and
 *  the long names of `long` (`name=letter`). */
function opts(c: Ctx, cmd: string, letters: string, long = "") {
  const names = Object.fromEntries(long.split(" ").filter(Boolean).map((x) => x.split("=")));
  const has = new Set<string>();
  const val = new Map<string, string>();
  const rest: string[] = [];
  const a = c.args;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === "--") {
      rest.push(...a.slice(i + 1));
      break;
    }
    if (a[i].startsWith("--")) {
      const [name, v] = a[i].slice(2).split(/=(.*)/s);
      const l = names[name];
      if (!l) throw new Unsupported("option", { cmd, opt: a[i] });
      has.add(l);
      if (letters.includes(`${l}:`)) val.set(l, v ?? a[++i] ?? "");
    } else if (a[i].length > 1 && a[i][0] === "-") {
      for (let j = 1; j < a[i].length; j++) {
        const l = a[i][j];
        const at = letters.indexOf(l);
        if (at < 0 || l === ":") throw new Unsupported("option", { cmd, opt: `-${l}` });
        has.add(l);
        if (letters[at + 1] === ":") {
          const v = a[i].slice(j + 1) || a[++i];
          if (v === undefined) {
            c.err(`${cmd}: option requires an argument -- '${l}'\n`);
            throw new Usage();
          }
          val.set(l, v);
          break;
        }
      }
    } else rest.push(a[i]);
  }
  return { has: (l: string) => has.has(l), val: (l: string) => val.get(l), rest };
}

const tryHelp = (cmd: string) => `Try '${cmd} --help' for more information.\n`;

/** Runs `f` on each name; a file system error prints `say(name, error)`. */
function each(c: Ctx, names: string[], f: (name: string) => void, say: (name: string, e: string) => string): number {
  let code = 0;
  for (const n of names) {
    try {
      f(n);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      c.err(`${say(n, e.message)}\n`);
      code = 1;
    }
  }
  return code;
}
const fail = (m: string): never => {
  throw new FsError(m);
};

/** The text of each file, or of stdin. */
function inputs(c: Ctx, names: string[], say: (n: string, e: string) => string): { code: number; files: { name: string; text: string }[] } {
  const files: { name: string; text: string }[] = [];
  const code = each(
    c,
    names.length ? names : ["-"],
    (n) => files.push({ name: n, text: n === "-" ? (c.stdin ?? "") : c.fs.read(n, c.me) }),
    say,
  );
  return { code, files };
}
const lines = (s: string) => (s ? s.replace(/\n$/, "").split("\n") : []);

/** Commands that read the keyboard when they are given no file. */
export function readsTty(name: string, args: string[]): boolean {
  const files = args.filter((a) => !a.startsWith("-") || a === "-").length;
  if (args.includes("-") && ["cat", "sort", "head", "tail", "wc"].includes(name)) return true;
  if (name === "grep") return files < 2 && !args.some((a) => /^-[a-zA-Z]*[rR]/.test(a));
  if (name === "awk" || name === "cut") return files < (name === "awk" ? 2 : 1) + (args.includes("-F") ? 1 : 0);
  if (name === "tee" || name === "xargs") return true;
  if (name === "head" || name === "tail") return args.filter((a, i) => !a.startsWith("-") && !/^-[nc]$/.test(args[i - 1] ?? "")).length === 0;
  return ["cat", "sort", "uniq", "wc"].includes(name) && files === 0;
}

/** Every node under `path`, itself first; an unreadable folder is reported. */
function walk(c: Ctx, path: string, n: Inode, f: (p: string, n: Inode) => void, bad: (p: string, e: string) => void) {
  f(path, n);
  if (n.kind !== "d") return;
  let kids: [string, Inode][];
  try {
    kids = c.fs.list(n, c.me);
  } catch (e) {
    return bad(path, (e as Error).message);
  }
  for (const [name, k] of kids) walk(c, joinPath(path, name), k, f, bad);
}

// ----------------------------------------------------------------------- ls

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const two = (n: number) => String(n).padStart(2, "0");
function lsDate(t: number, now: number): string {
  const d = new Date(t);
  const day = `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2)}`;
  const recent = t <= now && now - t < 15778476000;
  return `${day} ${recent ? `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}` : ` ${d.getUTCFullYear()}`}`;
}
const isoDate = (t: number) => `${new Date(t).toISOString().replace("T", " ").replace("Z", "000000")} +0000`;

/** The colours of `ls`, as ANSI codes the page turns into classes. */
function paint(c: Ctx, name: string, n: Inode, dangling: boolean): string {
  if (!c.tty) return name;
  const m = n.mode;
  const code = dangling
    ? "31"
    : n.kind === "l"
      ? "36"
      : n.kind === "d"
        ? m & 0o1000 && m & 2
          ? "42"
          : m & 2
            ? "43"
            : "34"
        : m & 0o4000
          ? "41"
          : m & 0o2000
            ? "44"
            : m & 0o111
              ? "32"
              : "";
  return code ? `\x1b[${code}m${name}\x1b[0m` : name;
}
/** On a terminal, `ls` quotes the names a shell would cut. */
const quoteName = (s: string) =>
  /^[\p{L}\p{N}_.,:@%+/-]+$/u.test(s) ? s : s.includes("'") ? `"${s}"` : `'${s}'`;
const human = (n: number) => {
  if (n < 1024) return String(n);
  let u = -1;
  while (n >= 1024 && u < 4) {
    n /= 1024;
    u++;
  }
  return `${n < 10 ? (Math.ceil(n * 10) / 10).toFixed(1) : Math.ceil(n)}${"KMGTP"[u]}`;
};

function ls(c: Ctx): number {
  const o = opts(c, "ls", "laAidhRrtS1nFp", "all=a almost-all=A inode=i directory=d human-readable=h recursive=R reverse=r");
  const long = o.has("l") || o.has("n");
  let code = 0;
  type Row = { name: string; path: string; n: Inode };
  const sort = (rows: Row[]) => {
    rows.sort((a, b) =>
      o.has("t")
        ? b.n.mtime - a.n.mtime || byName(a.name, b.name)
        : o.has("S")
          ? sizeOf(b.n) - sizeOf(a.n) || byName(a.name, b.name)
          : byName(a.name, b.name),
    );
    if (o.has("r")) rows.reverse();
    return rows;
  };
  const show = (rows: Row[], total: boolean) => {
    const quoted = rows.map((r) => (c.tty ? quoteName(r.name) : r.name));
    const pad = quoted.some((q, i) => q !== rows[i].name);
    const label = (r: Row, i: number) => {
      const dangling = r.n.kind === "l" && !c.fs.peek(r.path, c.me);
      let s = (pad && quoted[i] === r.name ? " " : "") + paint(c, quoted[i], r.n, dangling);
      if (long && r.n.kind === "l") s += ` -> ${r.n.target}`;
      else if ((o.has("F") || o.has("p")) && r.n.kind === "d") s += "/";
      else if (o.has("F") && !long && r.n.kind === "l") s += "@";
      else if (o.has("F") && r.n.kind === "f" && r.n.mode & 0o111) s += "*";
      return s;
    };
    const ino = Math.max(0, ...rows.map((r) => String(r.n.ino).length));
    if (!long) {
      const cells = rows.map((r, i) => ({
        s: (o.has("i") ? `${String(r.n.ino).padStart(ino)} ` : "") + label(r, i),
        w: (o.has("i") ? ino + 1 : 0) + (pad && quoted[i] === r.name ? 1 : 0) + quoted[i].length,
      }));
      if (!cells.length) return;
      if (!c.tty || o.has("1")) return c.out(cells.map((x) => `${x.s}\n`).join(""));
      // As few rows as fit, filled column by column.
      for (let rowsN = 1; ; rowsN++) {
        const cols: (typeof cells)[] = [];
        for (let k = 0; k < cells.length; k += rowsN) cols.push(cells.slice(k, k + rowsN));
        const widths = cols.map((col) => Math.max(...col.map((x) => x.w)));
        if (rowsN < cells.length && widths.reduce((a, b) => a + b + 2, -2) > c.sh.cols) continue;
        for (let r = 0; r < rowsN; r++)
          c.out(
            `${cols
              .filter((col) => col[r])
              .map((col, k, all) => col[r].s + (k < all.length - 1 ? " ".repeat(widths[cols.indexOf(col)] + 2 - col[r].w) : ""))
              .join("")}\n`,
          );
        return;
      }
    }
    const size = (n: Inode) => (o.has("h") ? human(sizeOf(n)) : String(sizeOf(n)));
    const id = (r: Row, k: "uid" | "gid") =>
      o.has("n") ? String(k === "uid" ? (USERS[r.n.uid]?.uid ?? 0) : (GROUPS[r.n.gid] ?? 0)) : r.n[k];
    const w = (f: (r: Row) => string) => Math.max(0, ...rows.map((r) => f(r).length));
    const wl = w((r) => String(r.n.nlink));
    const wu = w((r) => id(r, "uid"));
    const wg = w((r) => id(r, "gid"));
    const ws = w((r) => size(r.n));
    const acl = rows.some((r) => r.n.acl || r.n.dacl);
    if (total) {
      const k = rows.reduce((s, r) => s + (r.n.kind === "l" ? 0 : Math.ceil(sizeOf(r.n) / 4096) * 4), 0);
      c.out(`total ${o.has("h") && k ? human(k * 1024) : k}\n`);
    }
    rows.forEach((r, i) =>
      c.out(
        `${o.has("i") ? `${String(r.n.ino).padStart(ino)} ` : ""}${modeString(r.n)}${acl ? (r.n.acl || r.n.dacl ? "+" : " ") : ""} ` +
          `${String(r.n.nlink).padStart(wl)} ${id(r, "uid").padEnd(wu)} ${id(r, "gid").padEnd(wg)} ${size(r.n).padStart(ws)} ` +
          `${lsDate(r.n.mtime, c.fs.now())} ${label(r, i)}\n`,
      ),
    );
  };
  const files: Row[] = [];
  const dirs: Row[] = [];
  for (const name of o.rest.length ? o.rest : ["."]) {
    try {
      let n = c.fs.get(name, c.me, false);
      if (n.kind === "l" && !long && !o.has("d")) n = c.fs.peek(name, c.me) ?? n;
      (n.kind === "d" && !o.has("d") ? dirs : files).push({ name, path: name, n });
    } catch (e) {
      c.err(`ls: cannot access '${name}': ${(e as Error).message}\n`);
      code = 2;
    }
  }
  if (files.length) show(sort(files), false);
  const heads = o.rest.length > 1 || o.has("R");
  let first = !files.length;
  const open = (d: Row) => {
    let kids: [string, Inode][];
    try {
      kids = c.fs.list(d.n, c.me);
    } catch (e) {
      c.err(`ls: cannot open directory '${d.name}': ${(e as Error).message}\n`);
      code = 2;
      return;
    }
    if (heads) c.out(`${first ? "" : "\n"}${d.name}:\n`);
    first = false;
    const rows = kids
      .filter(([k]) => o.has("a") || o.has("A") || k[0] !== ".")
      .map(([k, n]) => ({ name: k, path: joinPath(d.path, k), n }));
    sort(rows);
    if (o.has("a")) {
      const up = c.fs.peek(joinPath(d.path, ".."), c.me) ?? d.n;
      rows.unshift({ name: ".", path: d.path, n: d.n }, { name: "..", path: joinPath(d.path, ".."), n: up });
    }
    // A folder one may list but not enter: the names show, nothing else.
    show(rows, long);
    if (o.has("R"))
      for (const r of rows) if (r.n.kind === "d" && r.name !== "." && r.name !== "..") open({ ...r, name: joinPath(d.name, r.name) });
  };
  sort(dirs).forEach(open);
  return code;
}

// ------------------------------------------------------------- cp, mv, rm, ln

/** Where each source goes: into a folder, or onto a name. */
function targets(c: Ctx, cmd: string, args: string[], noDir = false, into?: string): [string, string][] | null {
  if (into !== undefined) args = [...args, into];
  if (!args.length) {
    c.err(`${cmd}: missing file operand\n${tryHelp(cmd)}`);
    return null;
  }
  if (args.length === 1) {
    c.err(`${cmd}: missing destination file operand after '${args[0]}'\n${tryHelp(cmd)}`);
    return null;
  }
  const dest = args[args.length - 1];
  const from = args.slice(0, -1);
  const d = noDir && c.fs.peek(dest, c.me, false)?.kind === "l" ? null : c.fs.peek(dest, c.me);
  if (d?.kind === "d") return from.map((f) => [f, joinPath(dest, basename(f) === ".." ? "." : basename(f))]);
  if (from.length > 1 || into !== undefined) {
    c.err(`${cmd}: target '${dest}': ${d ? ENOTDIR : ENOENT}\n`);
    return null;
  }
  return [[from[0], dest]];
}

const real = (c: Ctx, p: string): string => {
  try {
    return c.fs.walk(p, c.me, false).path;
  } catch {
    try {
      return joinPath(c.fs.walk(dirname(p), c.me).path, basename(p));
    } catch {
      return normalize(joinPath(c.me.cwd, p));
    }
  }
};
const inside = (child: string, parent: string) => child === parent || child.startsWith(parent === "/" ? "/" : `${parent}/`);

function cp(c: Ctx): number {
  const o = opts(c, "cp", "rRapvfdt:", "recursive=r archive=a preserve=p verbose=v force=f target-directory=t");
  const list = targets(c, "cp", o.rest, false, o.val("t"));
  if (!list) return 1;
  const deep = o.has("r") || o.has("R") || o.has("a");
  const keep = o.has("p") || o.has("a");
  let code = 0;
  const bad = (m: string) => {
    c.err(`cp: ${m}\n`);
    code = 1;
  };
  const copy = (from: string, to: string, src: Inode) => {
    const old = c.fs.peek(to, c.me);
    try {
      let made: Inode;
      if (src.kind === "d") {
        if (old && old.kind !== "d") return bad(`cannot overwrite non-directory '${to}' with directory '${from}'`);
        let kids: [string, Inode][];
        try {
          kids = c.fs.list(src, c.me);
        } catch (e) {
          return bad(`cannot access '${from}': ${(e as Error).message}`);
        }
        made = old ?? c.fs.mkdir(to, c.me, (src.mode & 0o777) | 0o700);
        if (o.has("v") && !old) c.out(`'${from}' -> '${to}'\n`);
        for (const [k, n] of kids) copy(joinPath(from, k), joinPath(to, k), n);
      } else {
        if (old?.kind === "d") return bad(`cannot overwrite directory '${to}' with non-directory '${from}'`);
        if (src.kind === "l") {
          if (c.fs.peek(to, c.me, false)) c.fs.unlink(to, c.me);
          made = c.fs.symlink(src.target, to, c.me);
        } else {
          if (!c.fs.can(src, c.me.user, 4)) return bad(`cannot open '${from}' for reading: ${EACCES}`);
          const data = src.data;
          try {
            made = c.fs.openWrite(to, c.me, false, src.mode & 0o777);
          } catch (e) {
            if (!o.has("f") || !old) throw e;
            c.fs.unlink(to, c.me);
            made = c.fs.openWrite(to, c.me, false, src.mode & 0o777);
          }
          made.data = data;
        }
        if (o.has("v")) c.out(`'${from}' -> '${to}'\n`);
      }
      if (keep && made.kind !== "l") {
        if (c.me.user === "root") {
          made.uid = src.uid;
          made.gid = src.gid;
        }
        made.mode = src.mode;
        made.mtime = src.mtime;
        if (src.acl) made.acl = cloneAcl(src.acl);
        if (src.dacl) made.dacl = cloneAcl(src.dacl);
      }
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      bad(`cannot create ${src.kind === "d" ? "directory" : "regular file"} '${to}': ${e.message}`);
    }
  };
  for (const [from, to] of list) {
    let src: Inode;
    try {
      src = c.fs.get(from, c.me, !deep && !o.has("d"));
    } catch (e) {
      bad(`cannot stat '${from}': ${(e as Error).message}`);
      continue;
    }
    if (src.kind === "d" && !deep) bad(`-r not specified; omitting directory '${from}'`);
    else if (c.fs.peek(to, c.me) === src) bad(`'${from}' and '${to}' are the same file`);
    else if (src.kind === "d" && inside(real(c, to), real(c, from))) bad(`cannot copy a directory, '${from}', into itself, '${to}'`);
    else copy(from, to, src);
  }
  return code;
}

function mv(c: Ctx): number {
  const o = opts(c, "mv", "fvnTt:", "force=f verbose=v no-clobber=n target-directory=t");
  const list = targets(c, "mv", o.rest, o.has("T"), o.val("t"));
  if (!list) return 1;
  let code = 0;
  for (const [from, to] of list) {
    const bad = (m: string) => {
      c.err(`mv: ${m}\n`);
      code = 1;
    };
    let src: Inode;
    try {
      src = c.fs.get(from, c.me, false);
    } catch (e) {
      bad(`cannot stat '${from}': ${(e as Error).message}`);
      continue;
    }
    const old = c.fs.peek(to, c.me, false);
    if (old && o.has("n")) continue;
    if (old === src) bad(`'${from}' and '${to}' are the same file`);
    else if (src.kind === "d" && inside(real(c, to), real(c, from)))
      bad(`cannot move '${from}' to a subdirectory of itself, '${to}'`);
    else if (old && src.kind === "d" && old.kind !== "d") bad(`cannot overwrite non-directory '${to}' with directory '${from}'`);
    else if (old && old.kind === "d" && src.kind !== "d") bad(`cannot overwrite directory '${to}' with non-directory '${from}'`);
    else
      try {
        c.fs.rename(from, to.replace(/(.)\/+$/, "$1"), c.me);
        if (o.has("v")) c.out(`renamed '${from}' -> '${to}'\n`);
      } catch (e) {
        bad(`cannot move '${from}' to '${to}': ${(e as Error).message}`);
      }
  }
  return code;
}

function rm(c: Ctx): number {
  const o = opts(c, "rm", "rRfvd", "recursive=r force=f verbose=v dir=d");
  const deep = o.has("r") || o.has("R");
  if (!o.rest.length) {
    if (o.has("f")) return 0;
    c.err(`rm: missing operand\n${tryHelp("rm")}`);
    return 1;
  }
  let code = 0;
  const gone = (p: string, n: Inode): boolean => {
    if (n.kind === "d") {
      if (!deep && !(o.has("d") && !n.entries.size)) throw new FsError(EISDIR);
      let ok = true;
      if (n.entries.size) for (const [k, kid] of c.fs.list(n, c.me)) ok = drop(joinPath(p, k), kid) && ok;
      if (!ok) return false;
      c.fs.rmdir(p, c.me);
      if (o.has("v")) c.out(`removed directory '${p}'\n`);
    } else {
      c.fs.unlink(p, c.me);
      if (o.has("v")) c.out(`removed '${p}'\n`);
    }
    return true;
  };
  const drop = (p: string, n: Inode): boolean => {
    try {
      return gone(p, n);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      c.err(`rm: cannot remove '${p}': ${e.message}\n`);
      code = 1;
      return false;
    }
  };
  for (const p of o.rest) {
    if (deep && /(^|\/)\.\.?\/*$/.test(p)) {
      c.err(`rm: refusing to remove '.' or '..' directory: skipping '${p}'\n`);
      code = 1;
    } else if (deep && real(c, p) === "/") {
      c.err("rm: it is dangerous to operate recursively on '/'\nrm: use --no-preserve-root to override this failsafe\n");
      code = 1;
    } else
      try {
        drop(p, c.fs.get(p, c.me, false));
      } catch (e) {
        if (!(e instanceof FsError)) throw e;
        if (o.has("f") && e.message === ENOENT) continue;
        c.err(`rm: cannot remove '${p}': ${e.message}\n`);
        code = 1;
      }
  }
  return code;
}

function ln(c: Ctx): number {
  const o = opts(c, "ln", "sfnvTrt:", "symbolic=s force=f no-dereference=n verbose=v relative=r target-directory=t");
  const sym = o.has("s");
  const args = o.rest.length === 1 && !o.has("t") ? [o.rest[0], "."] : o.rest;
  const list = targets(c, "ln", args, o.has("n") || o.has("T"), o.val("t"));
  if (!list) return 1;
  let code = 0;
  for (const [from, to] of list) {
    const bad = (m: string) => {
      c.err(`ln: ${m}\n`);
      code = 1;
    };
    const kind = sym ? "symbolic" : "hard";
    try {
      const src = sym ? null : c.fs.peek(from, c.me, false);
      if (!sym) {
        if (!src) {
          try {
            c.fs.get(from, c.me, false);
          } catch (e) {
            bad(`failed to access '${from}': ${(e as Error).message}`);
          }
          continue;
        }
        if (src.kind === "d") {
          bad(`${from}: hard link not allowed for directory`);
          continue;
        }
      }
      const old = c.fs.peek(to, c.me, false);
      if (old && old === src) {
        bad(`'${from}' and '${to}' are the same file`);
        continue;
      }
      if (old && o.has("f") && old.kind !== "d") c.fs.unlink(to, c.me);
      if (sym) {
        let target = from;
        if (o.has("r")) {
          const a = real(c, from).split("/").filter(Boolean);
          const b = real(c, dirname(to)).split("/").filter(Boolean);
          while (a.length && a[0] === b[0]) {
            a.shift();
            b.shift();
          }
          target = [...b.map(() => ".."), ...a].join("/") || ".";
        }
        c.fs.symlink(target, to, c.me);
      } else c.fs.link(from, to, c.me);
      if (o.has("v")) c.out(`'${to}' ${sym ? "->" : "=>"} '${from}'\n`);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      bad(`failed to create ${kind} link '${to}'${!sym && e.message !== EEXIST ? ` => '${from}'` : ""}: ${e.message}`);
    }
  }
  return code;
}

// ---------------------------------------------------- owners, modes and ACLs

function changeAll(c: Ctx, cmd: string, names: string[], deep: boolean, f: (n: Inode, p: string) => void): number {
  let code = 0;
  const verb = cmd === "chmod" ? "changing permissions of" : cmd === "chgrp" ? "changing group of" : "changing ownership of";
  const bad = (m: string) => {
    c.err(`${cmd}: ${m}\n`);
    code = 1;
  };
  const one = (p: string, n: Inode) => {
    if (n.kind === "l") return;
    try {
      f(n, p);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      bad(`${verb} '${p}': ${e.message}`);
    }
  };
  for (const p of names) {
    let n: Inode;
    try {
      n = c.fs.get(p, c.me);
    } catch (e) {
      const dangling = c.fs.peek(p, c.me, false)?.kind === "l";
      bad(dangling ? `cannot operate on dangling symlink '${p}'` : `cannot access '${p}': ${(e as Error).message}`);
      continue;
    }
    if (deep) walk(c, p, n, one, (d, e) => bad(`cannot read directory '${d}': ${e}`));
    else one(p, n);
  }
  return code;
}

function chmod(c: Ctx): number {
  // `chmod -x file`: a mode, not an option.
  const args = c.args.map((a) => (/^-[rwxXst]+$/.test(a) ? `\0${a}` : a));
  const o = opts({ ...c, args }, "chmod", "Rvcf", "recursive=R verbose=v reference=:");
  let rest = o.rest.map((a) => a.replace("\0", ""));
  const ref = args.find((a) => a.startsWith("--reference="));
  let spec = rest[0];
  if (ref) {
    const n = c.fs.peek(ref.slice(12), c.me);
    if (!n) {
      c.err(`chmod: failed to get attributes of '${ref.slice(12)}': ${ENOENT}\n`);
      return 1;
    }
    spec = n.mode.toString(8).padStart(5, "0");
  } else rest = rest.slice(1);
  if (!spec || !rest.length) {
    c.err(`chmod: missing operand${spec ? ` after ‘${spec}’` : ""}\n${tryHelp("chmod")}`);
    return 1;
  }
  if (parseMode(spec, 0, false) === null) {
    c.err(`chmod: invalid mode: ‘${spec}’\n${tryHelp("chmod")}`);
    return 1;
  }
  return changeAll(c, "chmod", rest, o.has("R"), (n, p) => {
    const was = n.mode;
    c.fs.chmod(n, parseMode(spec, n.mode, n.kind === "d", c.me.umask)!, c.me);
    if (o.has("v") || (o.has("c") && was !== n.mode))
      c.out(`mode of '${p}' ${was === n.mode ? "retained as" : `changed from ${oct(was)} (${modeOf(n, was)}) to`} ${oct(n.mode)} (${modeString(n).slice(1)})\n`);
  });
}
const oct = (m: number) => m.toString(8).padStart(4, "0");
const modeOf = (n: Inode, mode: number) => modeString({ ...n, mode }).slice(1);

const userName = (s: string) => (s in USERS ? s : (Object.keys(USERS).find((u) => String(USERS[u].uid) === s) ?? null));
const groupName = (s: string) => (s in GROUPS ? s : (Object.keys(GROUPS).find((g) => String(GROUPS[g]) === s) ?? null));

function chown(c: Ctx, cmd: "chown" | "chgrp"): number {
  const o = opts(c, cmd, "Rvcfh", "recursive=R verbose=v reference=:");
  const ref = c.args.find((a) => a.startsWith("--reference="))?.slice(12);
  let rest = o.rest;
  let uid: string | null = null;
  let gid: string | null = null;
  if (ref) {
    const n = c.fs.peek(ref, c.me);
    if (!n) {
      c.err(`${cmd}: failed to get attributes of '${ref}': ${ENOENT}\n`);
      return 1;
    }
    if (cmd === "chown") uid = n.uid;
    gid = n.gid;
  } else {
    if (rest.length < 2) {
      c.err(`${cmd}: missing operand${rest[0] ? ` after ‘${rest[0]}’` : ""}\n${tryHelp(cmd)}`);
      return 1;
    }
    const spec = rest[0];
    rest = rest.slice(1);
    const [u, g] = cmd === "chgrp" ? ["", spec] : spec.split(/:(.*)/s);
    if (u) {
      uid = userName(u);
      if (!uid) {
        c.err(`${cmd}: invalid user: ‘${spec}’\n`);
        return 1;
      }
      // `alice:` is alice and her own group.
      if (g === "") gid = USERS[uid].groups[0];
    }
    if (g) {
      gid = groupName(g);
      if (!gid) {
        c.err(`${cmd}: invalid group: ‘${spec}’\n`);
        return 1;
      }
    }
  }
  return changeAll(c, cmd, rest, o.has("R"), (n) => c.fs.chown(n, uid, gid, c.me));
}

/** `rw`, `rwX`, `6` → bits; null when it isn't a permission. */
const permBits = (s: string, n: Inode): number | null =>
  /^[0-7]$/.test(s)
    ? Number(s)
    : /^[rwxX-]*$/.test(s)
      ? (s.includes("r") ? 4 : 0) | (s.includes("w") ? 2 : 0) | (s.includes("x") || (s.includes("X") && (n.kind === "d" || n.mode & 0o111)) ? 1 : 0)
      : null;

function setfacl(c: Ctx): number {
  const o = opts(c, "setfacl", "m:x:bkdR", "modify=m remove=x remove-all=b remove-default=k default=d recursive=R");
  if (!o.rest.length || !["m", "x", "b", "k"].some(o.has)) {
    c.err(`Usage: setfacl [-bkdR] { -m|-x ... } file ...\n${tryHelp("setfacl")}`);
    return 2;
  }
  type Entry = { def: boolean; tag: string; who: string; perm: string };
  const read = (opt: "m" | "x"): Entry[] | null => {
    const out: Entry[] = [];
    const src = o.val(opt) ?? "";
    let at = 0;
    for (const part of src.split(",")) {
      const f = part.trim().split(":");
      const def = /^d(efault)?$/.test(f[0]) ? !!f.shift() : o.has("d");
      const tag = { u: "u", user: "u", g: "g", group: "g", o: "o", other: "o", m: "m", mask: "m" }[f[0]];
      // `o:r` and `m:rx` may leave the empty field out.
      if (opt === "m" && f.length === 2 && (tag === "o" || tag === "m")) f.splice(1, 0, "");
      let who = f[1] ?? "";
      const known = !who || (tag === "u" ? userName(who) : tag === "g" ? groupName(who) : null);
      const ok = tag && known && (opt === "x" ? f.length <= 2 || !f[2] : f.length === 3 && permBits(f[2], c.fs.root) !== null);
      if (!ok) {
        const pos = at + (tag ? part.indexOf(":") + 2 : 1);
        c.err(`setfacl: Option -${opt}: Invalid argument near character ${pos}\n`);
        return null;
      }
      if (who) who = known as string;
      out.push({ def, tag: tag!, who, perm: f[2] ?? "" });
      at += part.length + 1;
    }
    return out;
  };
  const add = o.has("m") ? read("m") : [];
  const del = o.has("x") ? read("x") : [];
  if (!add || !del) return 2;

  const apply = (n: Inode) => {
    c.fs.checkOwner(n, c.me);
    if (o.has("b")) {
      if (n.acl) n.mode = (n.mode & ~0o070) | (n.acl.group << 3);
      n.acl = undefined;
    }
    if (o.has("b") || o.has("k")) n.dacl = undefined;
    for (const def of [false, true]) {
      const edits = add.filter((e) => e.def === def);
      const drops = del.filter((e) => e.def === def);
      if (!edits.length && !drops.length) continue;
      if (def && n.kind !== "d") {
        // With -R, default entries only go to the folders.
        if (o.has("R")) continue;
        fail("Only directories can have default ACLs");
      }
      const base = (): Acl => ({ users: new Map(), groups: new Map(), group: n.acl ? n.acl.group : (n.mode >> 3) & 7, mask: (n.mode >> 3) & 7 });
      const cur = def ? n.dacl : n.acl;
      const a: Acl = cur ? cloneAcl(cur) : base();
      let user = def ? (a.user ?? (n.mode >> 6) & 7) : (n.mode >> 6) & 7;
      let other = def ? (a.other ?? n.mode & 7) : n.mode & 7;
      let mask: number | null = null;
      for (const e of edits) {
        const bits = permBits(e.perm, n)!;
        if (e.tag === "o") other = bits;
        else if (e.tag === "m") mask = bits;
        else if (e.tag === "u") {
          if (e.who) a.users.set(e.who, bits);
          else user = bits;
        } else if (e.who) a.groups.set(e.who, bits);
        else a.group = bits;
      }
      for (const e of drops) {
        if (e.tag === "u") a.users.delete(e.who);
        if (e.tag === "g") a.groups.delete(e.who);
      }
      const extended = !!cur || a.users.size + a.groups.size > 0 || mask !== null;
      // The mask is worked out again: the union of what it has to let through.
      a.mask = mask ?? [...a.users.values(), ...a.groups.values()].reduce((x, y) => x | y, a.group);
      if (def) n.dacl = { ...a, user, other };
      else {
        n.mode = (n.mode & 0o7000) | (user << 6) | ((extended ? a.mask : a.group) << 3) | other;
        n.acl = extended ? a : undefined;
      }
    }
  };
  let code = 0;
  const bad = (p: string, e: string) => {
    c.err(`setfacl: ${p}: ${e}\n`);
    code = 1;
  };
  for (const p of o.rest) {
    try {
      const n = c.fs.get(p, c.me);
      const one = (q: string, x: Inode) => {
        if (x.kind === "l") return;
        try {
          apply(x);
        } catch (e) {
          if (!(e instanceof FsError)) throw e;
          bad(q, e.message);
        }
      };
      if (o.has("R")) walk(c, p, n, one, bad);
      else one(p, n);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      bad(p, e.message);
    }
  }
  return code;
}

function getfacl(c: Ctx): number {
  const o = opts(c, "getfacl", "pcR", "absolute-names=p omit-header=c recursive=R");
  if (!o.rest.length) {
    c.err(`Usage: getfacl [-pcR] file ...\n${tryHelp("getfacl")}`);
    return 2;
  }
  let warned = false;
  const show = (p: string, n: Inode) => {
    if (n.kind === "l") return;
    let name = p;
    if (!o.has("p") && p.startsWith("/") && !o.has("c")) {
      if (!warned) c.err("getfacl: Removing leading '/' from absolute path names\n");
      warned = true;
      name = p.replace(/^\/+/, "") || ".";
    }
    let s = "";
    if (!o.has("c")) {
      s += `# file: ${name}\n# owner: ${n.uid}\n# group: ${n.gid}\n`;
      if (n.mode & 0o7000) s += `# flags: ${n.mode & 0o4000 ? "s" : "-"}${n.mode & 0o2000 ? "s" : "-"}${n.mode & 0o1000 ? "t" : "-"}\n`;
    }
    const body = (a: Acl | undefined, user: number, group: number, other: number, pre: string) => {
      const line = (k: string, bits: number, capped: boolean) => {
        const row = `${pre}${k}:${rwx(bits)}`;
        const eff = a && capped && (bits & a.mask) !== bits ? `${row.length < 16 ? "\t\t\t" : row.length < 24 ? "\t\t" : "\t"}#effective:${rwx(bits & a.mask)}` : "";
        s += `${row}${eff}\n`;
      };
      line("user:", user, false);
      for (const [u, b] of a?.users ?? []) line(`user:${u}`, b, true);
      line("group:", group, true);
      for (const [g, b] of a?.groups ?? []) line(`group:${g}`, b, true);
      if (a && (pre === "" || a.users.size + a.groups.size)) line("mask:", a.mask, false);
      line("other:", other, false);
    };
    body(n.acl, (n.mode >> 6) & 7, n.acl ? n.acl.group : (n.mode >> 3) & 7, n.mode & 7, "");
    if (n.dacl) body(n.dacl, n.dacl.user ?? 7, n.dacl.group, n.dacl.other ?? 0, "default:");
    c.out(`${s}\n`);
  };
  return each(
    c,
    o.rest,
    (p) => {
      const n = c.fs.get(p, c.me);
      if (o.has("R")) walk(c, p, n, show, (d, e) => c.err(`getfacl: ${d}: ${e}\n`));
      else show(p, n);
    },
    (n, e) => `getfacl: ${n}: ${e}`,
  );
}

function chattr(c: Ctx): number {
  const deep = c.args.includes("-R");
  const args = c.args.filter((a) => a !== "-R");
  const spec = args.filter((a) => /^[-+=][a-zA-Z]+$/.test(a));
  const names = args.filter((a) => !spec.includes(a));
  if (!spec.length || !names.length) {
    c.err("Usage: chattr [-R] [-+=ia] files...\n");
    return 1;
  }
  for (const s of spec) if (/[^ia]/.test(s.slice(1))) throw new Unsupported("option", { cmd: "chattr", opt: s });
  return each(
    c,
    names,
    (p) => {
      const n = c.fs.get(p, c.me);
      const one = (_: string, x: Inode) => {
        if (x.kind === "l") return;
        if (c.me.user !== "root") fail(EPERM);
        for (const s of spec) {
          if (s[0] === "=") x.attrs.clear();
          for (const l of s.slice(1)) s[0] === "-" ? x.attrs.delete(l) : x.attrs.add(l);
        }
      };
      if (deep) walk(c, p, n, one, () => {});
      else one(p, n);
    },
    (n, e) => (e === EPERM ? `chattr: ${e} while setting flags on ${n}` : `chattr: ${e} while trying to stat ${n}`),
  );
}

function lsattr(c: Ctx): number {
  const o = opts(c, "lsattr", "dRa");
  const row = (p: string, n: Inode) => {
    if (n.kind === "l") return c.err(`lsattr: Operation not supported While reading flags on ${p}\n`);
    if (!c.fs.can(n, c.me.user, 4)) return c.err(`lsattr: ${EACCES} While reading flags on ${p}\n`);
    c.out(`----${n.attrs.has("i") ? "i" : "-"}${n.attrs.has("a") ? "a" : "-"}--------e------- ${p}\n`);
  };
  return each(
    c,
    o.rest.length ? o.rest : ["."],
    (p) => {
      const n = c.fs.get(p, c.me, false);
      if (n.kind !== "d" || o.has("d")) return row(p, n);
      const open = (d: string, x: Inode) => {
        for (const [k, kid] of c.fs.list(x, c.me)) {
          if (k[0] === "." && !o.has("a")) continue;
          row(joinPath(d, k), kid);
          if (o.has("R") && kid.kind === "d") {
            c.out(`\n${joinPath(d, k)}:\n`);
            open(joinPath(d, k), kid);
            c.out("\n");
          }
        }
      };
      open(p, n);
    },
    (n, e) => `lsattr: ${e} while trying to stat ${n}`,
  );
}

const TYPE: Record<string, string> = { f: "regular file", d: "directory", l: "symbolic link" };
function stat(c: Ctx): number {
  const o = opts(c, "stat", "c:L", "format=c dereference=L");
  if (!o.rest.length) {
    c.err(`stat: missing operand\n${tryHelp("stat")}`);
    return 1;
  }
  const f = o.val("c");
  return each(
    c,
    o.rest,
    (p) => {
      const n = c.fs.get(p, c.me, o.has("L"));
      const size = sizeOf(n);
      const type = n.kind === "f" && !size ? "regular empty file" : TYPE[n.kind];
      const blocks = n.kind === "l" ? 0 : Math.ceil(size / 4096) * 8;
      const uid = USERS[n.uid]?.uid ?? 0;
      const gid = GROUPS[n.gid] ?? 0;
      if (f !== undefined) {
        const vals: Record<string, string | number> = {
          a: n.mode.toString(8),
          A: modeString(n),
          U: n.uid,
          G: n.gid,
          u: uid,
          g: gid,
          h: n.nlink,
          i: n.ino,
          n: p,
          N: `'${p}'${n.kind === "l" ? ` -> '${n.target}'` : ""}`,
          F: type,
          s: size,
          b: blocks,
          B: 512,
          y: isoDate(n.mtime),
          Y: Math.floor(n.mtime / 1000),
          z: isoDate(n.mtime),
          x: isoDate(n.mtime),
          "%": "%",
        };
        c.out(
          `${f.replace(/%(.)/g, (_, k) => {
            if (!(k in vals)) throw new Unsupported("option", { cmd: "stat", opt: `%${k}` });
            return String(vals[k]);
          })}\n`,
        );
        return;
      }
      c.out(
        `  File: ${p}${n.kind === "l" ? ` -> ${n.target}` : ""}\n` +
          `  Size: ${String(size).padEnd(10)}\tBlocks: ${String(blocks).padEnd(10)} IO Block: 4096   ${type}\n` +
          `Device: 254,1\tInode: ${String(n.ino).padEnd(11)} Links: ${n.nlink}\n` +
          `Access: (${oct(n.mode)}/${modeString(n)})  Uid: (${String(uid).padStart(5)}/${n.uid.padStart(8)})   Gid: (${String(gid).padStart(5)}/${n.gid.padStart(8)})\n` +
          `Access: ${isoDate(n.mtime)}\nModify: ${isoDate(n.mtime)}\nChange: ${isoDate(n.mtime)}\n Birth: -\n`,
      );
    },
    (n, e) => `stat: cannot statx '${n}': ${e}`,
  );
}

// --------------------------------------------------------------------- find

/** `2020-01-01`, `01/31/2020`, with or without a time. */
function parseDate(s: string): number | null {
  const m =
    s.match(/^(?<y>\d{4})-(?<m>\d{1,2})-(?<d>\d{1,2})(?:[T ](?<h>\d{2}):(?<i>\d{2})(?::(?<s>\d{2}))?)?$/) ??
    s.match(/^(?<m>\d{1,2})\/(?<d>\d{1,2})\/(?<y>\d{4})(?: (?<h>\d{2}):(?<i>\d{2})(?::(?<s>\d{2}))?)?$/);
  if (!m) return null;
  const g = m.groups!;
  if (+g.m > 12 || +g.d > 31 || !+g.m || !+g.d) return null;
  return Date.UTC(+g.y, +g.m - 1, +g.d, +(g.h ?? 0), +(g.i ?? 0), +(g.s ?? 0));
}

function find(c: Ctx): number {
  const a = [...c.args];
  const paths: string[] = [];
  while (a.length && !/^[-(!]/.test(a[0])) paths.push(a.shift()!);
  if (!paths.length) paths.push(".");
  let max = Infinity;
  let min = 0;
  let depthFirst = false;
  let acts = false;
  let code = 0;
  const batches: { argv: string[]; files: string[] }[] = [];
  type At = { path: string; n: Inode; depth: number; prune: boolean };
  type Test = (x: At) => boolean;
  const die = (m: string): never => {
    c.err(`find: ${m}\n`);
    throw new Usage();
  };
  const arg = (t: string) => a.shift() ?? die(`missing argument to \`${t}'`);
  const exec = (argv: string[]) => c.sh.call(argv, c.me, { tty: c.tty, write: c.out }, { tty: true, write: c.err }, "", "find");
  /** `+n`, `-n`, `n` */
  const number = (t: string, v: string): ((x: number) => boolean) => {
    const m = v.match(/^([+-]?)(\d+)$/) ?? die(`invalid argument \`${v}' to \`${t}'`);
    const n = Number(m[2]);
    return (x) => (m[1] === "+" ? x > n : m[1] === "-" ? x < n : x === n);
  };
  const primary = (): Test => {
    const t = a.shift();
    if (t === undefined) return die("expected an expression");
    const now = c.fs.now();
    switch (t) {
      case "(": {
        const e = or();
        if (a.shift() !== ")") die("invalid expression; I was expecting to find a ')' somewhere but did not see one.");
        return e;
      }
      case "!":
      case "-not": {
        if (!a.length) die(`expected an expression after '${t}'`);
        const e = primary();
        return (x) => !e(x);
      }
      case "-maxdepth":
      case "-mindepth": {
        const v = arg(t);
        if (!/^\d+$/.test(v)) die(`Expected a positive decimal integer argument to ${t}, but got ‘${v}’`);
        if (t === "-maxdepth") max = Number(v);
        else min = Number(v);
        return () => true;
      }
      case "-depth":
        depthFirst = true;
        return () => true;
      case "-type": {
        const v = arg(t);
        if (!/^[fdl](,[fdl])*$/.test(v)) die(`Unknown argument to -type: ${v}`);
        return ({ n }) => v.split(",").includes(n.kind);
      }
      case "-name":
      case "-iname": {
        const re = globRe(arg(t), t === "-iname" ? "i" : "");
        return ({ path }) => re.test(basename(path));
      }
      case "-path": {
        const re = globRe(arg(t));
        return ({ path }) => re.test(path);
      }
      case "-size": {
        const v = arg(t);
        const m = v.match(/^([+-]?\d+)([ckMGbw]?)$/) ?? die(`invalid argument \`${v}' to \`-size'`);
        const unit = { c: 1, w: 2, b: 512, "": 512, k: 1024, M: 1048576, G: 1073741824 }[m[2]]!;
        const ok = number(t, m[1]);
        // Rounded up to whole units: a file of 2.5 KiB is 3k, so not -3k.
        return ({ n }) => ok(Math.ceil(sizeOf(n) / unit));
      }
      case "-empty":
        return ({ n }) => (n.kind === "d" ? !n.entries.size : n.kind === "f" && !n.data);
      case "-perm": {
        const v = arg(t);
        const how = /^[-/]/.test(v) ? v[0] : "";
        const bits = parseMode(v.slice(how.length), 0, false) ?? die(`invalid mode ‘${v}’`);
        return ({ n }) =>
          how === "-" ? (n.mode & bits) === bits : how === "/" ? !bits || (n.mode & bits) !== 0 : n.mode === bits;
      }
      case "-user": {
        const v = arg(t);
        const u = userName(v) ?? die(`‘${v}’ is not the name of a known user`);
        return ({ n }) => n.uid === u;
      }
      case "-group": {
        const v = arg(t);
        const g = groupName(v) ?? die(`‘${v}’ is not the name of an existing group`);
        return ({ n }) => n.gid === g;
      }
      case "-mtime":
      case "-mmin": {
        const ok = number(t, arg(t));
        const unit = t === "-mtime" ? 86400000 : 60000;
        return ({ n }) => ok(Math.floor((now - n.mtime) / unit));
      }
      case "-newermt": {
        const v = arg(t);
        const when = parseDate(v) ?? die(`I cannot figure out how to interpret ‘${v}’ as a date or time`);
        return ({ n }) => n.mtime > when;
      }
      case "-newer": {
        const v = arg(t);
        const ref = c.fs.peek(v, c.me) ?? die(`‘${v}’: ${ENOENT}`);
        return ({ n }) => n.mtime > ref.mtime;
      }
      case "-inum": {
        const ok = number(t, arg(t));
        return ({ n }) => ok(n.ino);
      }
      case "-links": {
        const ok = number(t, arg(t));
        return ({ n }) => ok(n.nlink);
      }
      case "-samefile": {
        const v = arg(t);
        const ref = c.fs.peek(v, c.me) ?? die(`‘${v}’: ${ENOENT}`);
        return ({ n }) => n === ref;
      }
      case "-prune":
        return (x) => (x.prune = true);
      case "-print":
      case "-print0":
      case "-ls":
        if (t === "-ls") throw new Unsupported("option", { cmd: "find", opt: t });
        acts = true;
        return ({ path }) => (c.out(path + (t === "-print" ? "\n" : "\0")), true);
      case "-delete":
        acts = depthFirst = true;
        return ({ path, n }) => {
          if (path === ".") return true;
          try {
            if (n.kind === "d") c.fs.rmdir(path, c.me);
            else c.fs.unlink(path, c.me);
            return true;
          } catch (e) {
            if (!(e instanceof FsError)) throw e;
            c.err(`find: cannot delete ‘${path}’: ${e.message}\n`);
            code = 1;
            return false;
          }
        };
      case "-exec": {
        acts = true;
        const argv: string[] = [];
        for (;;) {
          const w = a.shift();
          if (w === undefined) die("missing argument to `-exec'");
          if (w === ";") {
            if (!argv.length) die("missing argument to `-exec'");
            return ({ path }) => exec(argv.map((s) => s.split("{}").join(path))) === 0;
          }
          if (w === "+" && argv[argv.length - 1] === "{}") {
            const b = { argv: argv.slice(0, -1), files: [] as string[] };
            batches.push(b);
            return ({ path }) => !!b.files.push(path);
          }
          argv.push(w!);
        }
      }
      case "-ok":
      case "-printf":
      case "-regex":
      case "-iregex":
      case "-execdir":
      case "-xdev":
      case "-mount":
      case "-nouser":
      case "-nogroup":
      case "-atime":
      case "-ctime":
      case "-writable":
      case "-readable":
      case "-executable":
      case "-quit":
        throw new Unsupported("option", { cmd: "find", opt: t });
    }
    return t.startsWith("-") ? die(`unknown predicate \`${t}'`) : die(`paths must precede expression: \`${t}'`);
  };
  const and = (): Test => {
    let l = primary();
    while (a.length && !["-o", "-or", ")"].includes(a[0])) {
      if (a[0] === "-a" || a[0] === "-and") a.shift();
      const [x, y] = [l, primary()];
      l = (n) => x(n) && y(n);
    }
    return l;
  };
  const or = (): Test => {
    let l = and();
    while (a[0] === "-o" || a[0] === "-or") {
      a.shift();
      const [x, y] = [l, and()];
      l = (n) => x(n) || y(n);
    }
    return l;
  };
  let test: Test = () => true;
  if (a.length) {
    test = or();
    if (a.length) die("you have too many ')'");
  }
  const visit = (path: string, n: Inode, depth: number) => {
    const x: At = { path, n, depth, prune: false };
    const look = () => {
      if (depth >= min && test(x) && !acts) c.out(`${path}\n`);
    };
    if (!depthFirst) look();
    if (n.kind === "d" && depth < max && !x.prune) {
      try {
        for (const [k, kid] of c.fs.list(n, c.me)) {
          // Its name is read from the folder; the rest takes the right to
          // enter it.
          if (!c.fs.can(n, c.me.user, 1)) {
            c.err(`find: ‘${joinPath(path, k)}’: ${EACCES}\n`);
            code = 1;
          } else if (n.entries.get(k) === kid) visit(joinPath(path, k), kid, depth + 1);
        }
      } catch (e) {
        if (!(e instanceof FsError)) throw e;
        c.err(`find: ‘${path}’: ${e.message}\n`);
        code = 1;
      }
    }
    if (depthFirst) look();
  };
  for (const p of paths) {
    try {
      visit(p, c.fs.get(p, c.me, false), 0);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      c.err(`find: ‘${p}’: ${e.message}\n`);
      code = 1;
    }
  }
  for (const b of batches) if (b.files.length && exec([...b.argv, ...b.files]) !== 0) code = 1;
  return code;
}

// --------------------------------------------------------------------- text

/** A POSIX basic or extended regular expression, in JavaScript's syntax. */
function regex(src: string, extended: boolean, fixed: boolean, flags: string): RegExp | null {
  let s = "";
  if (fixed) s = src.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
  else
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (ch === "\\" && i + 1 < src.length) {
        const d = src[++i];
        if ("<>".includes(d)) s += "\\b";
        else if (!extended && "+?|(){}".includes(d)) s += d;
        else s += `\\${d}`;
      } else if (ch === "[") {
        let j = i + 1;
        if (src[j] === "^") j++;
        if (src[j] === "]") j++;
        while (j < src.length && src[j] !== "]") j += src.startsWith("[:", j) ? Math.max(1, src.indexOf(":]", j) + 2 - j) : 1;
        s += src
          .slice(i, j + 1)
          .replace(/\[:(\w+):\]/g, (_, n) => POSIX[n] ?? "")
          .replace(/\\/g, "\\\\")
          .replace(/^(\[\^?)\]/, "$1\\]")
          .replace(/\\\\s/g, "\\s");
        i = j;
      } else if (!extended && "+?|(){}".includes(ch)) s += `\\${ch}`;
      else if (!extended && ch === "*" && (!s || s === "^")) s += "\\*";
      else s += ch;
    }
  try {
    return new RegExp(s, flags);
  } catch {
    return null;
  }
}

function grep(c: Ctx, extended = false): number {
  const o = opts(
    c,
    "grep",
    "ivnclLrREFGwxqohHse:m:",
    "ignore-case=i invert-match=v line-number=n count=c files-with-matches=l recursive=r extended-regexp=E fixed-strings=F word-regexp=w quiet=q only-matching=o color=h",
  );
  const rest = [...o.rest];
  let pat = o.val("e") ?? rest.shift();
  if (pat === undefined) {
    c.err("Usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.\n");
    return 2;
  }
  const ext = extended || o.has("E");
  let re = regex(pat, ext, o.has("F"), "");
  if (!re) {
    c.err("grep: Invalid regular expression\n");
    return 2;
  }
  pat = re.source;
  if (o.has("w")) pat = `(?<!\\w)(?:${pat})(?!\\w)`;
  if (o.has("x")) pat = `^(?:${pat})$`;
  re = new RegExp(pat, o.has("i") ? "gi" : "g");
  const deep = o.has("r") || o.has("R");
  let code = 0;
  const bad = (p: string, e: string) => {
    if (!o.has("s")) c.err(`grep: ${p}: ${e}\n`);
    code = 2;
  };
  const files: { name: string; text: string }[] = [];
  for (const p of rest.length ? rest : deep ? ["."] : ["-"]) {
    if (p === "-") {
      files.push({ name: "(standard input)", text: c.stdin ?? "" });
      continue;
    }
    try {
      const n = c.fs.get(p, c.me);
      if (n.kind === "d" && deep)
        walk(
          c,
          p,
          n,
          (q, x) => {
            if (x.kind !== "f") return;
            if (!c.fs.can(x, c.me.user, 4)) return bad(q, EACCES);
            files.push({ name: rest.length ? q : q.slice(2), text: x.data });
          },
          bad,
        );
      else files.push({ name: p, text: c.fs.read(p, c.me) });
    } catch (e) {
      bad(p, (e as Error).message);
    }
  }
  const names = o.has("H") || ((deep || rest.length > 1) && !o.has("h"));
  const limit = o.val("m") ? Number(o.val("m")) : Infinity;
  let any = false;
  for (const f of files) {
    let n = 0;
    lines(f.text).forEach((l, i) => {
      re!.lastIndex = 0;
      if (n >= limit || re!.test(l) === o.has("v")) return;
      n++;
      if (o.has("q") || o.has("c") || o.has("l") || o.has("L")) return;
      const pre = (names ? `${f.name}:` : "") + (o.has("n") ? `${i + 1}:` : "");
      if (o.has("o")) for (const m of l.match(re!) ?? []) c.out(`${pre}${m}\n`);
      else c.out(`${pre}${c.tty && !o.has("v") ? l.replace(re!, (m) => (m ? `\x1b[31m${m}\x1b[0m` : "")) : l}\n`);
    });
    if (n) any = true;
    if (o.has("q")) continue;
    if (o.has("c")) c.out(`${names ? `${f.name}:` : ""}${n}\n`);
    else if (o.has("l") ? n : o.has("L") && !n) c.out(`${f.name}\n`);
  }
  return code && !(any && o.has("q")) ? code : any ? 0 : 1;
}

function headTail(c: Ctx, cmd: "head" | "tail"): number {
  const args = c.args.map((a) => a.replace(/^-(\d+)$/, "-n$1"));
  const o = opts({ ...c, args }, cmd, "n:c:qv", "lines=n bytes=c");
  const spec = o.val("c") ?? o.val("n") ?? "10";
  const m = spec.match(/^([+-]?)(\d+)$/);
  if (!m) {
    c.err(`${cmd}: invalid number of ${o.has("c") ? "bytes" : "lines"}: ‘${spec}’\n`);
    return 1;
  }
  const n = Number(m[2]);
  const { code, files } = inputs(c, o.rest, (f, e) =>
    e === EISDIR ? `${cmd}: error reading '${f}': ${e}` : `${cmd}: cannot open '${f}' for reading: ${e}`,
  );
  files.forEach((f, i) => {
    if (o.rest.length > 1 && !o.has("q")) c.out(`${i ? "\n" : ""}==> ${f.name} <==\n`);
    const parts = o.has("c") ? Array.from(f.text) : f.text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    const cut = cmd === "head" ? (m[1] === "-" ? parts.slice(0, n ? -n : undefined) : parts.slice(0, n)) : m[1] === "+" ? parts.slice(Math.max(0, n - 1)) : n ? parts.slice(-n) : [];
    c.out(cut.join(""));
  });
  return code;
}

function wc(c: Ctx): number {
  const o = opts(c, "wc", "lwcm", "lines=l words=w bytes=c chars=m");
  const all = !["l", "w", "c", "m"].some(o.has);
  const { code, files } = inputs(c, o.rest, (f, e) => `wc: ${f}: ${e}`);
  const rows = files.map((f) => {
    const n: number[] = [];
    if (all || o.has("l")) n.push((f.text.match(/\n/g) ?? []).length);
    if (all || o.has("w")) n.push((f.text.match(/\S+/g) ?? []).length);
    if (o.has("m")) n.push(Array.from(f.text).length);
    if (all || o.has("c")) n.push(new TextEncoder().encode(f.text).length);
    return { n, name: o.rest.length ? f.name : "" };
  });
  if (o.rest.length > 1) rows.push({ n: (rows[0]?.n ?? [0]).map((_, k) => rows.reduce((s, r) => s + r.n[k], 0)), name: "total" });
  const bytes = files.reduce((s, f) => s + f.text.length, 0);
  const wide = (rows[0]?.n.length ?? 1) === 1 && o.rest.length < 2 ? 0 : o.rest.length ? String(bytes).length : 7;
  for (const r of rows) c.out(`${r.n.map((x) => String(x).padStart(wide)).join(" ")}${r.name ? ` ${r.name}` : ""}\n`);
  return code;
}

function sort(c: Ctx): number {
  const o = opts(c, "sort", "rnufk:t:o:h", "reverse=r numeric-sort=n unique=u key=k field-separator=t output=o");
  const { code, files } = inputs(c, o.rest, (f, e) => (e === EISDIR ? `sort: read failed: ${f}: ${e}` : `sort: cannot read: ${f}: ${e}`));
  if (code) return 2;
  const k = o.val("k")?.match(/^(\d+)(?:\.\d+)?([nr]*)(?:,\d+([nr]*))?$/);
  if (o.has("k") && !k) throw new Unsupported("option", { cmd: "sort", opt: `-k ${o.val("k")}` });
  const t = o.val("t");
  const key = (l: string) => (k ? (t ? l.split(t) : l.trim().split(/\s+/)).slice(Number(k[1]) - 1).join(t ?? " ") : l);
  const mods = k ? k[2] + (k[3] ?? "") : "";
  const num = (s: string) => {
    const m = s.trim().match(/^(-?\d*\.?\d+)([KMGT]?)/);
    return m ? Number(m[1]) * (o.has("h") ? 1024 ** " KMGT".indexOf(m[2] || " ") : 1) : 0;
  };
  const numeric = o.has("n") || o.has("h") || mods.includes("n");
  const cmp = (a: string, b: string) => (numeric ? num(key(a)) - num(key(b)) : byName(key(a), key(b)));
  let out = files.flatMap((f) => lines(f.text)).sort((a, b) => cmp(a, b) || (o.has("u") ? 0 : byName(a, b)));
  if (o.has("r") || mods.includes("r")) out.reverse();
  if (o.has("u")) out = out.filter((l, i) => !i || (numeric ? cmp(l, out[i - 1]) !== 0 : l !== out[i - 1]));
  const text = out.map((l) => `${l}\n`).join("");
  if (!o.has("o")) c.out(text);
  else
    return each(c, [o.val("o")!], (p) => void (c.fs.openWrite(p, c.me, false).data = text), (p, e) => `sort: open failed: ${p}: ${e}`);
  return 0;
}

// -------------------------------------------------------------- the rest

const text = (cmd: string, say = (n: string, e: string) => `${cmd}: ${n}: ${e}`) => say;

function sudo(c: Ctx): number {
  const a = [...c.args];
  let user = "root";
  let shell = "";
  while (a[0]?.startsWith("-")) {
    const f = a.shift()!;
    if (f === "-u" || f === "--user") {
      const u = a.shift() ?? "";
      const known = userName(u.replace(/^#/, ""));
      if (!known) {
        c.err(`sudo: unknown user ${u}\nsudo: error initializing audit plugin sudoers_audit\n`);
        return 1;
      }
      user = known;
    } else if (f === "-i" || f === "-s") shell = f;
    else if (f === "--") break;
    else if (f === "-l") {
      c.out(`User ${c.me.user} may run the following commands on jardin:\n    (ALL : ALL) NOPASSWD: ALL\n`);
      return 0;
    } else if (f !== "-E" && f !== "-n" && f !== "-H") throw new Unsupported("option", { cmd: "sudo", opt: f });
  }
  if (c.me.user !== "root" && !USERS[c.me.user].groups.includes("sudo")) {
    c.err(`${c.me.user} is not in the sudoers file.\n`);
    return 1;
  }
  const s = { ...newSession(user, shell === "-i" ? undefined : c.me.cwd), umask: c.me.umask };
  while (/^[A-Za-z_]\w*=/.test(a[0] ?? "")) {
    const [k, v] = a.shift()!.split(/=(.*)/s);
    s.vars[k] = v;
  }
  if (!a.length) {
    if (shell) {
      c.sh.stack.push(s);
      return 0;
    }
    c.err("usage: sudo -h | -K | -k | -V\nusage: sudo [-i|-s] [-u user] [command [arg ...]]\n");
    return 1;
  }
  return c.sh.call(a, s, { tty: c.tty, write: c.out }, { tty: true, write: c.err }, c.stdin, "sudo");
}

/** `bash`, `sh`: a shell in the shell, or a script with -c. */
function bash(c: Ctx): number {
  if (!c.args.length) {
    c.sh.stack.push({ ...c.me, vars: { ...c.me.vars } });
    return 0;
  }
  if (c.args[0] !== "-c") throw new Unsupported("option", { cmd: "bash", opt: c.args[0] });
  if (c.args[1] === undefined) {
    c.err("bash: -c: option requires an argument\n");
    return 2;
  }
  return c.sh.script(c.args[1], { ...c.me, vars: { ...c.me.vars } }, { tty: c.tty, write: c.out }, { tty: true, write: c.err }, c.stdin);
}

function su(c: Ctx): number {
  const a = c.args.filter((x) => x !== "-" && x !== "-l");
  const user = a[0] ?? "root";
  if (user.startsWith("-")) throw new Unsupported("option", { cmd: "su", opt: user });
  if (!USERS[user]) {
    c.err(`su: user ${user} does not exist or the user entry does not contain all the required fields\n`);
    return 1;
  }
  if (c.me.user !== "root") {
    c.err("su: Authentication failure\n");
    return 1;
  }
  if (a[1] === "-c") return c.sh.script(a[2] ?? "", newSession(user, c.me.cwd), { tty: c.tty, write: c.out }, { tty: true, write: c.err }, c.stdin);
  c.sh.stack.push(newSession(user, c.args.length > a.length ? undefined : c.me.cwd));
  return 0;
}

function test(c: Ctx, args: string[], cmd: string): number {
  const a = [...args];
  let neg = false;
  while (a[0] === "!" && a.length > 1) {
    neg = !neg;
    a.shift();
  }
  const n = a.length === 2 ? c.fs.peek(a[1], c.me, !/^-[Lh]$/.test(a[0])) : null;
  let r: boolean;
  if (!a.length) r = false;
  else if (a.length === 1) r = !!a[0];
  else if (a.length === 2) {
    const ops: Record<string, () => boolean> = {
      "-e": () => !!n,
      "-f": () => n?.kind === "f",
      "-d": () => n?.kind === "d",
      "-L": () => n?.kind === "l",
      "-h": () => n?.kind === "l",
      "-s": () => !!n && sizeOf(n) > 0,
      "-r": () => !!n && c.fs.can(n, c.me.user, 4),
      "-w": () => !!n && c.fs.can(n, c.me.user, 2),
      "-x": () => !!n && c.fs.can(n, c.me.user, 1),
      "-u": () => !!n && !!(n.mode & 0o4000),
      "-g": () => !!n && !!(n.mode & 0o2000),
      "-k": () => !!n && !!(n.mode & 0o1000),
      "-z": () => !a[1],
      "-n": () => !!a[1],
    };
    if (!ops[a[0]]) throw new Unsupported("option", { cmd, opt: a[0] });
    r = ops[a[0]]();
  } else if (a.length === 3) {
    const [x, op, y] = a;
    const num: Record<string, (p: number, q: number) => boolean> = {
      "-eq": (p, q) => p === q,
      "-ne": (p, q) => p !== q,
      "-lt": (p, q) => p < q,
      "-le": (p, q) => p <= q,
      "-gt": (p, q) => p > q,
      "-ge": (p, q) => p >= q,
    };
    if (op === "=" || op === "==") r = x === y;
    else if (op === "!=") r = x !== y;
    else if (op === "-ef") r = !!c.fs.peek(x, c.me) && c.fs.peek(x, c.me) === c.fs.peek(y, c.me);
    else if (num[op]) r = num[op](Number(x), Number(y));
    else throw new Unsupported("option", { cmd, opt: op });
  } else throw new Unsupported("option", { cmd, opt: a.join(" ") });
  return Number(r === neg);
}

/** `a\nb\t` → the characters (echo -e, printf). */
const unescape = (s: string) =>
  s.replace(/\\([ntr\\a0])/g, (_, k) => ({ n: "\n", t: "\t", r: "\r", "\\": "\\", a: "", "0": "\0" })[k as "n"]);

const RAW: Record<string, Command> = {
  ls: { run: ls, usage: ["ls [-lAaidhRrtSF1n] [FILE]..."] },
  cd: {
    builtin: true,
    usage: ["cd [DIR]", "cd -"],
    run(c) {
      const to = c.args[0] === "-" ? (c.me.vars.OLDPWD ?? c.me.cwd) : (c.args[0] ?? c.me.vars.HOME);
      if (c.args.length > 1) {
        c.err("bash: cd: too many arguments\n");
        return 1;
      }
      return each(
        c,
        [to],
        (p) => {
          const r = c.fs.walk(p, c.me);
          if (r.node.kind !== "d") fail(ENOTDIR);
          if (!c.fs.can(r.node, c.me.user, 1)) fail(EACCES);
          // bash remembers the way in: `cd link` shows the link in the prompt.
          const abs = normalize(p.startsWith("/") ? p : joinPath(c.me.cwd, p));
          c.me.vars.OLDPWD = c.me.cwd;
          c.me.cwd = c.fs.peek(abs, c.me) === r.node ? abs : r.path;
          if (c.args[0] === "-") c.out(`${c.me.cwd}\n`);
        },
        text("bash: cd"),
      );
    },
  },
  pwd: { usage: ["pwd [-P]"], run: (c) => c.out(`${c.args[0] === "-P" ? c.fs.walk(".", c.me).path : c.me.cwd}\n`) },
  cat: {
    usage: ["cat [-n] [FILE]..."],
    run(c) {
      const o = opts(c, "cat", "n", "number=n");
      const { code, files } = inputs(c, o.rest, text("cat"));
      const all = files.map((f) => f.text).join("");
      c.out(o.has("n") ? lines(all).map((l, i) => `${String(i + 1).padStart(6)}\t${l}\n`).join("") : all);
      return code;
    },
  },
  echo: {
    usage: ["echo [-n] [-e] [STRING]..."],
    run(c) {
      const a = [...c.args];
      let nl = true;
      let esc = false;
      while (/^-[neE]+$/.test(a[0] ?? "")) {
        const f = a.shift()!;
        if (f.includes("n")) nl = false;
        if (f.includes("e")) esc = true;
      }
      c.out((esc ? unescape(a.join(" ")) : a.join(" ")) + (nl ? "\n" : ""));
    },
  },
  printf: {
    usage: ["printf FORMAT [ARGUMENT]..."],
    run(c) {
      const [f, ...a] = c.args;
      if (f === undefined) {
        c.err("printf: usage: printf [-v var] format [arguments]\n");
        return 2;
      }
      do {
        const before = a.length;
        c.out(
          unescape(f).replace(/%([sd%])|%[^sd%]/g, (m, k) => {
            if (!k) throw new Unsupported("option", { cmd: "printf", opt: m });
            return k === "%" ? "%" : (a.shift() ?? (k === "d" ? "0" : ""));
          }),
        );
        if (a.length === before) break;
      } while (a.length);
    },
  },
  touch: {
    usage: ["touch [-c] FILE..."],
    run(c) {
      const o = opts(c, "touch", "c", "no-create=c");
      if (!o.rest.length) {
        c.err(`touch: missing file operand\n${tryHelp("touch")}`);
        return 1;
      }
      return each(
        c,
        o.rest,
        (p) => {
          const n = c.fs.peek(p, c.me);
          if (!n && o.has("c")) return;
          if (n?.attrs.has("i")) fail(EPERM);
          if (n && (n.uid === c.me.user || c.fs.can(n, c.me.user, 2))) n.mtime = c.fs.now();
          else c.fs.openWrite(p, c.me, true);
        },
        (n, e) => `touch: cannot touch '${n}': ${e}`,
      );
    },
  },
  mkdir: {
    usage: ["mkdir [-pv] [-m MODE] DIRECTORY..."],
    run(c) {
      const o = opts(c, "mkdir", "pvm:", "parents=p verbose=v mode=m");
      if (!o.rest.length) {
        c.err(`mkdir: missing operand\n${tryHelp("mkdir")}`);
        return 1;
      }
      const m = o.val("m");
      if (m !== undefined && parseMode(m, 0o777, true) === null) {
        c.err(`mkdir: invalid mode ‘${m}’\n`);
        return 1;
      }
      return each(
        c,
        o.rest,
        (p) => {
          const make = (q: string) => {
            const n = c.fs.mkdir(q, c.me);
            if (o.has("v")) c.out(`mkdir: created directory '${q}'\n`);
            return n;
          };
          if (o.has("p")) {
            const parts = p.split("/").filter(Boolean);
            let at = p.startsWith("/") ? "/" : "";
            let made: Inode | null = null;
            for (const x of parts) {
              at = at ? joinPath(at, x) : x;
              const n = c.fs.peek(at, c.me);
              made = null;
              if (!n) made = make(at);
              else if (n.kind !== "d") fail(at === p ? EEXIST : ENOTDIR);
            }
            if (made && m !== undefined) made.mode = parseMode(m, 0o777, true)!;
          } else {
            const n = make(p);
            if (m !== undefined) n.mode = parseMode(m, 0o777, true)! | (n.mode & 0o2000);
          }
        },
        (n, e) => `mkdir: cannot create directory ‘${n}’: ${e}`,
      );
    },
  },
  rmdir: {
    usage: ["rmdir DIRECTORY..."],
    run(c) {
      const o = opts(c, "rmdir", "v", "verbose=v");
      if (!o.rest.length) {
        c.err(`rmdir: missing operand\n${tryHelp("rmdir")}`);
        return 1;
      }
      return each(c, o.rest, (p) => c.fs.rmdir(p, c.me), (n, e) => `rmdir: failed to remove '${n}': ${e}`);
    },
  },
  cp: { run: cp, usage: ["cp [-rapvf] SOURCE... DEST"] },
  mv: { run: mv, usage: ["mv [-vnf] SOURCE... DEST"] },
  rm: { run: rm, usage: ["rm [-rfvd] FILE..."] },
  ln: { run: ln, usage: ["ln [-f] TARGET LINK", "ln -s [-fnr] TARGET LINK"] },
  readlink: {
    usage: ["readlink [-f] FILE..."],
    run(c) {
      const o = opts(c, "readlink", "fen");
      let code = 0;
      for (const p of o.rest) {
        if (o.has("f") || o.has("e")) {
          const n = c.fs.peek(p, c.me);
          if (n) c.out(`${c.fs.walk(p, c.me).path}\n`);
          else {
            const l = c.fs.peek(p, c.me, false);
            const to = l?.kind === "l" ? (l.target[0] === "/" ? l.target : joinPath(dirname(real(c, p)), l.target)) : p;
            if (o.has("f") && c.fs.peek(dirname(to), c.me)) c.out(`${normalize(real(c, to))}\n`);
            else code = 1;
          }
          continue;
        }
        const n = c.fs.peek(p, c.me, false);
        if (n?.kind === "l") c.out(`${n.target}\n`);
        else code = 1;
      }
      return code;
    },
  },
  stat: { run: stat, usage: ["stat [-L] [-c FORMAT] FILE..."] },
  chmod: { run: chmod, usage: ["chmod [-Rvc] MODE FILE...", "MODE: 2770, u+x,g-w,o=, g+rwX, u+s, g+s, +t"] },
  chown: { run: (c) => chown(c, "chown"), usage: ["chown [-R] [OWNER][:[GROUP]] FILE..."] },
  chgrp: { run: (c) => chown(c, "chgrp"), usage: ["chgrp [-R] GROUP FILE..."] },
  umask: {
    builtin: true,
    usage: ["umask [-S] [MODE]"],
    run(c) {
      const [a] = c.args;
      if (!a) return c.out(`${oct(c.me.umask)}\n`);
      if (a === "-S") {
        const m = ~c.me.umask & 0o777;
        const s = (b: number) => rwx(b).replace(/-/g, "");
        return c.out(`u=${s((m >> 6) & 7)},g=${s((m >> 3) & 7)},o=${s(m & 7)}\n`);
      }
      if (/^[0-7]{1,4}$/.test(a)) c.me.umask = parseInt(a, 8) & 0o777;
      else {
        const m = parseMode(a, ~c.me.umask & 0o777, true);
        if (m === null) {
          c.err(`bash: umask: ${a}: ${/^\d/.test(a) ? "octal number out of range" : "invalid symbolic mode operator"}\n`);
          return 1;
        }
        c.me.umask = ~m & 0o777;
      }
    },
  },
  setfacl: { run: setfacl, usage: ["setfacl [-R] [-d] -m u:USER:rwx,g:GROUP:rx FILE...", "setfacl [-R] [-d] -x u:USER FILE...", "setfacl -b FILE...", "setfacl -k DIRECTORY..."] },
  getfacl: { run: getfacl, usage: ["getfacl [-cpR] FILE..."] },
  chattr: { run: chattr, usage: ["chattr [-R] +i|-i|+a|-a FILE..."] },
  lsattr: { run: lsattr, usage: ["lsattr [-daR] [FILE]..."] },
  find: {
    run: find,
    usage: [
      "find [PATH]... [-maxdepth N] [TEST]... [ACTION]",
      "TEST: -type f|d|l  -name GLOB  -iname GLOB  -path GLOB  -size [+-]N[ckM]  -perm [-/]MODE  -user U  -group G",
      "      -mtime [+-]N  -mmin [+-]N  -newermt DATE  -newer FILE  -empty  -inum N  -links N  -samefile FILE  !  -o  ( )",
      "ACTION: -print  -print0  -delete  -exec CMD {} \\;  -exec CMD {} +  -prune",
    ],
  },
  grep: { run: (c) => grep(c), usage: ["grep [-ivnclLrEFwxqohs] PATTERN [FILE]..."] },
  egrep: { run: (c) => grep(c, true) },
  head: { run: (c) => headTail(c, "head"), usage: ["head [-n N] [-c N] [FILE]..."] },
  tail: { run: (c) => headTail(c, "tail"), usage: ["tail [-n [+]N] [-c N] [FILE]..."] },
  wc: { run: wc, usage: ["wc [-lwcm] [FILE]..."] },
  sort: { run: sort, usage: ["sort [-rnuh] [-k N] [-t SEP] [-o FILE] [FILE]..."] },
  uniq: {
    usage: ["uniq [-cdu] [FILE]"],
    run(c) {
      const o = opts(c, "uniq", "cdu", "count=c repeated=d unique=u");
      const { code, files } = inputs(c, o.rest.slice(0, 1), text("uniq"));
      const groups: [string, number][] = [];
      for (const l of files.flatMap((f) => lines(f.text))) {
        const last = groups[groups.length - 1];
        if (last && last[0] === l) last[1]++;
        else groups.push([l, 1]);
      }
      for (const [l, n] of groups)
        if (!(o.has("d") && n < 2) && !(o.has("u") && n > 1)) c.out(`${o.has("c") ? `${String(n).padStart(7)} ` : ""}${l}\n`);
      return code;
    },
  },
  cut: {
    usage: ["cut -d SEP -f LIST [FILE]...", "cut -c LIST [FILE]..."],
    run(c) {
      const o = opts(c, "cut", "d:f:c:s", "delimiter=d fields=f characters=c");
      const spec = o.val("f") ?? o.val("c");
      if (!spec) {
        c.err(`cut: you must specify a list of bytes, characters, or fields\n${tryHelp("cut")}`);
        return 1;
      }
      const ranges = spec.split(",").map((r) => r.match(/^(\d*)(-?)(\d*)$/));
      if (ranges.some((r) => !r || !(r[1] || r[3]))) {
        c.err(`cut: invalid field value ‘${spec}’\n${tryHelp("cut")}`);
        return 1;
      }
      const keep = (i: number) => ranges.some((r) => i >= Number(r![1] || 1) && i <= (r![2] ? Number(r![3] || Infinity) : Number(r![1])));
      const sep = o.has("c") ? "" : (o.val("d") ?? "\t");
      const { code, files } = inputs(c, o.rest, text("cut"));
      for (const l of files.flatMap((f) => lines(f.text))) {
        if (sep && !l.includes(sep)) {
          if (!o.has("s")) c.out(`${l}\n`);
        } else c.out(`${(sep ? l.split(sep) : Array.from(l)).filter((_, i) => keep(i + 1)).join(sep)}\n`);
      }
      return code;
    },
  },
  awk: {
    usage: ["awk [-F SEP] '{print $1, $3}' [FILE]..."],
    run(c) {
      const o = opts(c, "awk", "F:");
      const [prog, ...names] = o.rest;
      const m = prog?.match(/^\s*\{\s*print\s*(.*?)\s*;?\s*\}\s*$/);
      const parts = m?.[1] ? (m[1].match(/\$\w+|"[^"]*"|,|\S/g) ?? []) : ["$0"];
      if (!m || parts.some((p) => !/^(\$(\d+|NF)|"[^"]*"|,)$/.test(p))) throw new Unsupported("option", { cmd: "awk", opt: prog ?? "" });
      const { code, files } = inputs(c, names, (n, e) => `awk: cannot open "${n}" (${e})`);
      const sep = o.val("F");
      for (const l of files.flatMap((f) => lines(f.text))) {
        const f = sep && sep !== " " ? l.split(sep) : l.trim().split(/\s+/);
        c.out(
          `${parts
            .map((p) => (p === "," ? " " : p[0] === '"' ? unescape(p.slice(1, -1)) : p === "$0" ? l : p === "$NF" ? (f[f.length - 1] ?? "") : (f[Number(p.slice(1)) - 1] ?? "")))
            .join("")}\n`,
        );
      }
      return code ? 2 : 0;
    },
  },
  tee: {
    usage: ["tee [-a] FILE..."],
    run(c) {
      const o = opts(c, "tee", "a", "append=a");
      c.out(c.stdin ?? "");
      return each(c, o.rest, (p) => void (c.fs.openWrite(p, c.me, o.has("a")).data += c.stdin ?? ""), text("tee"));
    },
  },
  xargs: {
    usage: ["xargs [-0] [-n N] [-I {}] COMMAND [ARG]..."],
    run(c) {
      const a = [...c.args];
      let zero = false;
      let n = Infinity;
      let mark = "";
      while (a[0]?.startsWith("-")) {
        const f = a.shift()!;
        if (f === "-0") zero = true;
        else if (/^-n/.test(f)) n = Number(f.slice(2) || a.shift()) || 1;
        else if (/^-I/.test(f)) mark = f.slice(2) || a.shift() || "{}";
        else if (f !== "-r") throw new Unsupported("option", { cmd: "xargs", opt: f });
      }
      const src = c.stdin ?? "";
      const items = zero ? src.split("\0").filter(Boolean) : mark ? lines(src) : (src.match(/(?:"[^"\n]*"|'[^'\n]*'|\\.|[^\s"'\\])+/g) ?? []).map((w) => w.replace(/"([^"]*)"|'([^']*)'|\\(.)/g, "$1$2$3"));
      const argv = a.length ? a : ["echo"];
      let code = 0;
      const go = (v: string[]) => {
        if (c.sh.call(v, c.me, { tty: c.tty, write: c.out }, { tty: true, write: c.err }, "", "xargs")) code = 123;
      };
      if (mark) for (const it of items) go(argv.map((x) => x.split(mark).join(it)));
      else for (let i = 0; i < items.length; i += n) go([...argv, ...items.slice(i, i + n)]);
      return code;
    },
  },
  basename: { usage: ["basename NAME [SUFFIX]"], run: (c) => c.out(`${basename(c.args[0] ?? "").replace(new RegExp(`(?<=.)${(c.args[1] ?? "").replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}$`), "")}\n`) },
  dirname: { usage: ["dirname NAME"], run: (c) => c.out(`${dirname(c.args[0] ?? "")}\n`) },
  whoami: { usage: ["whoami"], run: (c) => c.out(`${c.me.user}\n`) },
  hostname: { usage: ["hostname"], run: (c) => c.out("jardin\n") },
  uname: { usage: ["uname [-a] [-r]"], run: (c) => c.out(c.args[0] === "-a" ? "Linux jardin 6.12.0-amd64 #1 SMP Debian x86_64 GNU/Linux\n" : c.args[0] === "-r" ? "6.12.0-amd64\n" : "Linux\n") },
  id: {
    usage: ["id [-un] [-gn] [-Gn] [USER]"],
    run(c) {
      const o = opts(c, "id", "unGg");
      const who = o.rest[0] ?? c.me.user;
      const u = USERS[who];
      if (!u) {
        c.err(`id: ‘${who}’: no such user\n`);
        return 1;
      }
      const g = (n: string) => `${GROUPS[n]}(${n})`;
      const name = o.has("n");
      if (o.has("u")) c.out(`${name ? who : u.uid}\n`);
      else if (o.has("g")) c.out(`${name ? u.groups[0] : u.gid}\n`);
      else if (o.has("G")) c.out(`${u.groups.map((x) => (name ? x : GROUPS[x])).join(" ")}\n`);
      else c.out(`uid=${u.uid}(${who}) gid=${g(u.groups[0])} groups=${u.groups.map(g).join(",")}\n`);
    },
  },
  groups: {
    usage: ["groups [USER]"],
    run(c) {
      const who = c.args[0] ?? c.me.user;
      if (!USERS[who]) {
        c.err(`groups: ‘${who}’: no such user\n`);
        return 1;
      }
      c.out(`${c.args[0] ? `${who} : ` : ""}${USERS[who].groups.join(" ")}\n`);
    },
  },
  getent: {
    usage: ["getent passwd|group [NAME]"],
    run(c) {
      const file = { passwd: "/etc/passwd", group: "/etc/group" }[c.args[0]];
      if (!file) throw new Unsupported("option", { cmd: "getent", opt: c.args[0] ?? "" });
      const rows = lines(c.fs.read(file, { ...c.me, user: "root" })).filter((l) => !c.args[1] || l.startsWith(`${c.args[1]}:`));
      c.out(rows.map((l) => `${l}\n`).join(""));
      return rows.length ? 0 : 2;
    },
  },
  sudo: { run: sudo, usage: ["sudo [-u USER] COMMAND [ARG]...", "sudo -i", "sudo -s"] },
  su: { run: su, usage: ["su [-] [USER]"] },
  bash: { run: bash, usage: ["bash -c 'COMMAND'"] },
  sh: { run: bash },
  exit: {
    builtin: true,
    usage: ["exit"],
    run(c) {
      if (c.sh.stack.length > 1) c.sh.stack.pop();
      c.out("exit\n");
    },
  },
  env: { usage: ["env"], run: (c) => c.out(Object.entries({ ...c.me.vars, PWD: c.me.cwd }).map(([k, v]) => `${k}=${v}\n`).join("")) },
  export: {
    builtin: true,
    usage: ["export NAME=VALUE"],
    run(c) {
      for (const a of c.args) {
        const [k, v] = a.split(/=(.*)/s);
        if (v !== undefined) c.me.vars[k] = v;
      }
    },
  },
  history: {
    builtin: true,
    usage: ["history"],
    run: (c) => c.out(c.sh.history.map((l, i) => `${String(i + 1).padStart(5)}  ${l}\n`).join("")),
  },
  clear: { usage: ["clear"], run: (c) => void (c.sh.cleared = true) },
  which: {
    usage: ["which COMMAND..."],
    run(c) {
      let code = 0;
      for (const n of c.args) {
        if (COMMANDS[n] && !COMMANDS[n].builtin) c.out(`/usr/bin/${n}\n`);
        else code = 1;
      }
      return code;
    },
  },
  type: {
    builtin: true,
    usage: ["type COMMAND..."],
    run(c) {
      let code = 0;
      for (const n of c.args) {
        if (COMMANDS[n]) c.out(COMMANDS[n].builtin ? `${n} is a shell builtin\n` : `${n} is /usr/bin/${n}\n`);
        else {
          c.err(`bash: type: ${n}: not found\n`);
          code = 1;
        }
      }
      return code;
    },
  },
  true: { run: () => 0 },
  false: { run: () => 1 },
  ":": { builtin: true, run: () => 0 },
  test: { usage: ["test EXPRESSION", "[ EXPRESSION ]"], run: (c) => test(c, c.args, "test") },
  "[": {
    run(c) {
      if (c.args[c.args.length - 1] !== "]") {
        c.err("bash: [: missing `]'\n");
        return 2;
      }
      return test(c, c.args.slice(0, -1), "[");
    },
  },
  man: {
    usage: ["man COMMAND"],
    run(c) {
      const n = c.args[c.args.length - 1];
      if (!n) {
        c.err("What manual page do you want?\nFor example, try 'man man'.\n");
        return 1;
      }
      const u = COMMANDS[n]?.usage;
      if (!u) {
        c.err(`No manual entry for ${n}\n`);
        return 16;
      }
      c.out(`${n.toUpperCase()}(1)\n\n${u.map((l) => `    ${l}\n`).join("")}`);
    },
  },
  help: {
    builtin: true,
    run: (c) =>
      c.out(
        Object.values(COMMANDS)
          .filter((x) => x.usage)
          .map((x) => `${x.usage![0]}\n`)
          .sort(byName)
          .join(""),
      ),
  },
};

/** A wrong usage was already reported: the command just fails. */
export const COMMANDS: Record<string, Command> = Object.assign(
  Object.create(null) as Record<string, Command>,
  Object.fromEntries(
    Object.entries(RAW).map(([name, cmd]) => [
      name,
      {
        ...cmd,
        run(c: Ctx) {
          try {
            return cmd.run(c);
          } catch (e) {
            if (e instanceof Usage) return 1;
            throw e;
          }
        },
      },
    ]),
  ),
);
