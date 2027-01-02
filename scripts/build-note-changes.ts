// "Modifiée depuis ta lecture": what changed in each note, and when, from
// pensine's git history → content/note-changes.json, read by
// lib/node/note-changes.ts. The vault clone of fetch-notes.mjs is one commit
// deep, so the history comes on its own: a bare clone without the files
// (~2 MB), then every version of every note in one request (~15 MB, a couple
// of seconds), thrown away after. No Git LFS object is ever asked for.
//
// Dates are those of main (first parent, committer date): when a change went
// online, not when it was drafted. Never fails the build: without history
// (fixture vault, offline) the site simply says nothing.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { changesOf, type NoteChanges } from "../lib/node/note-diff";

const OUT = path.join(process.cwd(), "content", "note-changes.json");

export interface NoteChangesFile {
  /** Date of the vault this build shows, seconds since the epoch. */
  head: number;
  /** Path in content/posts, without ".md" → its changes. */
  notes: Record<string, NoteChanges>;
}

function write(data: NoteChangesFile) {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(data));
}

function build(dir: string): NoteChangesFile {
  // Same variables as scripts/fetch-notes.mjs.
  const url = process.env.NOTES_REPO_URL || "https://github.com/rwmicro/pensine.git";
  const token = process.env.NOTES_REPO_TOKEN;
  const branch = process.env.NOTES_REPO_BRANCH || "main";
  const subdir = (process.env.NOTES_SUBDIR || "").replace(/^\/+|\/+$/g, "");
  const cloneUrl =
    token && url.startsWith("https://")
      ? url.replace("https://", `https://x-access-token:${token}@`)
      : url;
  const git = (args: string[], input?: string) =>
    execFileSync("git", args, {
      cwd: dir,
      input,
      stdio: ["pipe", "pipe", "ignore"],
      maxBuffer: 1 << 30,
      timeout: 180_000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });

  git(["clone", "-q", "--bare", "--filter=blob:none", "--single-branch", "--no-tags", "--branch", branch, cloneUrl, "."]);
  // The commit the pages are built from: main may have moved since the fetch.
  let rev = "HEAD";
  try {
    const cache = process.env.NOTES_CACHE_DIR || path.join(process.cwd(), ".cache", "pensine");
    const built = execFileSync("git", ["-C", cache, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    git(["cat-file", "-e", `${built}^{commit}`]);
    rev = built;
  } catch {
    /* no local clone: main as it is */
  }

  const log = git([
    "-c", "core.quotePath=false", "log", rev, "--first-parent", "-m", "--reverse", "--raw",
    "--no-abbrev", "--no-renames", "--format=C %ct", "--", subdir ? `${subdir}/` : ".",
  ]).toString("utf8");

  const ZERO = /^0+$/;
  const history = new Map<string, { t: number; oid: string }[]>();
  let t = 0;
  for (const line of log.split("\n")) {
    if (line.startsWith("C ")) {
      // Dates can step back on main; a later commit never counts as older.
      t = Math.max(t, Number(line.slice(2)));
      continue;
    }
    const m = /^:\S+ \S+ (\S+) (\S+) \S+\t(.+)$/.exec(line);
    if (!m) continue;
    const file: string = m[3].startsWith('"') ? JSON.parse(m[3]) : m[3];
    if (!file.endsWith(".md")) continue;
    const key = (subdir ? file.slice(subdir.length + 1) : file).slice(0, -3);
    if (ZERO.test(m[2])) history.delete(key);
    else history.set(key, [...(history.get(key) ?? []), { t, oid: m[2] }]);
  }
  const head = t;
  for (const [key, revs] of history) if (revs.length < 2) history.delete(key);

  const oids = [...new Set([...history.values()].flat().map((r) => r.oid))];
  const text = new Map<string, string>();
  if (oids.length) {
    const list = oids.join("\n") + "\n";
    // One request for them all: cat-file alone would fetch them one by one.
    git(
      ["-c", "fetch.negotiationAlgorithm=noop", "fetch", "-q", "origin", "--no-tags", "--no-write-fetch-head",
       "--recurse-submodules=no", "--filter=blob:none", "--stdin"],
      list,
    );
    const blob = git(["cat-file", "--batch"], list);
    for (let at = 0; at < blob.length; ) {
      const eol = blob.indexOf(10, at);
      const [oid, , size] = blob.toString("utf8", at, eol).split(" ");
      const end = eol + 1 + Number(size);
      if (!Number.isFinite(end)) throw new Error("unreadable version");
      text.set(oid, blob.toString("utf8", eol + 1, end));
      at = end + 1;
    }
  }

  const notes: NoteChangesFile["notes"] = {};
  for (const [key, revs] of history) {
    const c = changesOf(revs.map((r) => ({ t: r.t, md: text.get(r.oid) ?? "" })));
    if (c) notes[key] = c;
  }
  return { head, notes };
}

write({ head: 0, notes: {} });
if (process.env.NOTES_LOCAL_DIR) {
  console.log("Note changes: local vault, no history.");
} else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pensine-history-"));
  try {
    const data = build(dir);
    write(data);
    console.log(`Note changes: ${Object.keys(data.notes).length} notes changed since a first version.`);
  } catch {
    // Not the error itself: git's command line can hold NOTES_REPO_TOKEN.
    console.warn("Note changes: pensine's history could not be read, no « modifiée » mark in this build.");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
