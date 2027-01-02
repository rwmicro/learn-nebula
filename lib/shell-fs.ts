// The file system behind the training terminal (/terminal/): inodes, hard and
// symbolic links, owners, the twelve mode bits, umask, POSIX ACLs and the `i`
// and `a` attributes. Every access is checked the way Linux does it, because
// "Permission denied" is half of what the missions teach. Pure and in memory:
// nothing here touches the reader's machine. Commands: lib/shell-commands.ts;
// the shell's syntax: lib/shell.ts.

export type Kind = "f" | "d" | "l";

/** An access or a default ACL. `mask` caps the named entries and the group. */
export interface Acl {
  users: Map<string, number>;
  groups: Map<string, number>;
  group: number;
  mask: number;
  /** Default ACLs only: the owner's and the others' entries. */
  user?: number;
  other?: number;
}

export interface Inode {
  ino: number;
  kind: Kind;
  /** Permission bits, special bits included (0o7777). */
  mode: number;
  uid: string;
  gid: string;
  mtime: number;
  nlink: number;
  data: string;
  entries: Map<string, Inode>;
  target: string;
  attrs: Set<string>;
  acl?: Acl;
  dacl?: Acl;
}

export interface User {
  uid: number;
  gid: number;
  /** Primary group first. */
  groups: string[];
  home: string;
}

// No prototype: a name typed by the reader ("constructor") is never found by
// accident.
export const USERS: Record<string, User> = Object.assign(Object.create(null) as Record<string, User>, {
  root: { uid: 0, gid: 0, groups: ["root"], home: "/root" },
  "www-data": { uid: 33, gid: 33, groups: ["www-data"], home: "/var/www" },
  etudiant: { uid: 1000, gid: 1000, groups: ["etudiant", "sudo", "dev"], home: "/home/etudiant" },
  alice: { uid: 1001, gid: 1001, groups: ["alice"], home: "/home/alice" },
  bob: { uid: 1002, gid: 1002, groups: ["bob", "dev"], home: "/home/bob" },
});
export const GROUPS: Record<string, number> = Object.assign(Object.create(null) as Record<string, number>, {
  root: 0,
  sudo: 27,
  "www-data": 33,
  etudiant: 1000,
  alice: 1001,
  bob: 1002,
  dev: 1100,
});

/** An errno, with the text strerror() gives. */
export class FsError extends Error {}
export const ENOENT = "No such file or directory";
export const EACCES = "Permission denied";
export const EPERM = "Operation not permitted";
export const ENOTDIR = "Not a directory";
export const EISDIR = "Is a directory";
export const EEXIST = "File exists";
export const ENOTEMPTY = "Directory not empty";
export const ELOOP = "Too many levels of symbolic links";

const R = 4;
const W = 2;
const X = 1;

export const cloneAcl = (a: Acl): Acl => ({ ...a, users: new Map(a.users), groups: new Map(a.groups) });

/** An absolute path without `.`, `..` or doubled slashes (text only). */
export function normalize(path: string): string {
  const out: string[] = [];
  for (const p of path.split("/")) {
    if (p === "..") out.pop();
    else if (p && p !== ".") out.push(p);
  }
  return `/${out.join("/")}`;
}

export const basename = (p: string) => {
  const s = p.replace(/\/+$/, "");
  return s ? s.slice(s.lastIndexOf("/") + 1) : "/";
};
export const dirname = (p: string) => {
  const s = p.replace(/\/+$/, "");
  const i = s.lastIndexOf("/");
  return i < 0 ? "." : i === 0 ? "/" : s.slice(0, i).replace(/\/+$/, "") || "/";
};
export const joinPath = (dir: string, name: string) => (dir.endsWith("/") ? dir + name : `${dir}/${name}`);

const utf8 = new TextEncoder();
/** Size in bytes, as `ls -l` shows it. */
export const sizeOf = (n: Inode) =>
  n.kind === "d" ? 4096 : utf8.encode(n.kind === "l" ? n.target : n.data).length;

/** Who is asking, from where, and with which umask. */
export interface Who {
  user: string;
  cwd: string;
  umask: number;
}

export class Fs {
  root: Inode;
  private nextIno = 131073;

  constructor(public now: () => number) {
    this.root = this.inode("d", 0o755, "root", "root");
    this.root.nlink = 2;
  }

  private inode(kind: Kind, mode: number, uid: string, gid: string): Inode {
    return {
      ino: this.nextIno++,
      kind,
      mode,
      uid,
      gid,
      mtime: this.now(),
      nlink: kind === "d" ? 2 : 1,
      data: "",
      entries: new Map(),
      target: "",
      attrs: new Set(),
    };
  }

  // ------------------------------------------------------------- permissions

  /** The bits (rwx) `user` holds on a node, ACL and mask included. */
  rights(n: Inode, user: string): number {
    if (user === "root") return n.kind === "d" || n.mode & 0o111 ? 7 : 6;
    const groups = USERS[user]?.groups ?? [];
    if (n.uid === user) return (n.mode >> 6) & 7;
    const a = n.acl;
    if (!a) return groups.includes(n.gid) ? (n.mode >> 3) & 7 : n.mode & 7;
    const named = a.users.get(user);
    if (named !== undefined) return named & a.mask;
    let got = 0;
    let member = false;
    if (groups.includes(n.gid)) {
      member = true;
      got |= a.group & a.mask;
    }
    for (const [g, bits] of a.groups)
      if (groups.includes(g)) {
        member = true;
        got |= bits & a.mask;
      }
    return member ? got : n.mode & 7;
  }

  can(n: Inode, user: string, want: number): boolean {
    return (this.rights(n, user) & want) === want;
  }

  // ------------------------------------------------------------------- paths

  /** The node at `path`, symbolic links followed (the last one unless
   *  `follow` is false). Each folder crossed needs its `x`. */
  get(path: string, who: Who, follow = true): Inode {
    return this.walk(path, who, follow).node;
  }

  /** Same, or null when it isn't there or can't be reached. */
  peek(path: string, who: Who, follow = true): Inode | null {
    try {
      return this.get(path, who, follow);
    } catch {
      return null;
    }
  }

  /** The node and its real path (every link resolved). */
  walk(path: string, who: Who, follow = true, depth = 0): { node: Inode; path: string } {
    if (!path) throw new FsError(ENOENT);
    if (depth > 20) throw new FsError(ELOOP);
    const abs = path.startsWith("/") ? path : joinPath(who.cwd, path);
    // `link/` means the folder behind the link.
    const wantDir = /\/\.?$/.test(abs);
    const parts = abs.split("/").filter((p) => p && p !== ".");
    const stack: { node: Inode; path: string }[] = [{ node: this.root, path: "/" }];
    for (let i = 0; i < parts.length; i++) {
      const cur = stack[stack.length - 1];
      if (cur.node.kind !== "d") throw new FsError(ENOTDIR);
      if (!this.can(cur.node, who.user, X)) throw new FsError(EACCES);
      if (parts[i] === "..") {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const child = cur.node.entries.get(parts[i]);
      if (!child) throw new FsError(ENOENT);
      const last = i === parts.length - 1;
      if (child.kind === "l" && (!last || follow || wantDir)) {
        const t = child.target.startsWith("/") ? child.target : joinPath(cur.path, child.target);
        const r = this.walk(t, who, true, depth + 1);
        // Its parents, so that `..` goes up from where the link leads.
        stack.length = 1;
        let n = this.root;
        for (const p of r.path.split("/").filter(Boolean)) {
          n = n.entries.get(p)!;
          stack.push({ node: n, path: joinPath(stack[stack.length - 1].path, p) });
        }
      } else stack.push({ node: child, path: joinPath(cur.path, parts[i]) });
    }
    const end = stack[stack.length - 1];
    if (wantDir && end.node.kind !== "d") throw new FsError(ENOTDIR);
    return end;
  }

  /** The folder a name lives in, and the name. */
  parent(path: string, who: Who): { dir: Inode; name: string; path: string } {
    const r = this.walk(dirname(path), who);
    if (r.node.kind !== "d") throw new FsError(ENOTDIR);
    if (!this.can(r.node, who.user, X)) throw new FsError(EACCES);
    return { dir: r.node, name: basename(path), path: r.path };
  }

  // ----------------------------------------------------------------- changes

  private writableDir(dir: Inode, who: Who) {
    if (!this.can(dir, who.user, W | X)) throw new FsError(EACCES);
    if (dir.attrs.has("i")) throw new FsError(EPERM);
  }

  private attach(dir: Inode, name: string, n: Inode) {
    dir.entries.set(name, n);
    dir.mtime = this.now();
    if (n.kind === "d") dir.nlink++;
  }

  /** A new node in `dir`: umask or default ACL, and the folder's group when
   *  it has the SGID bit. */
  private create(dir: Inode, name: string, kind: Kind, mode: number, who: Who): Inode {
    this.writableDir(dir, who);
    const n = this.inode(kind, mode, who.user, USERS[who.user]?.groups[0] ?? "root");
    if (dir.mode & 0o2000) n.gid = dir.gid;
    if (kind === "l") n.mode = 0o777;
    else if (dir.dacl) {
      // The default ACL takes the umask's place.
      const d = dir.dacl;
      const named = d.users.size + d.groups.size > 0;
      const mask = (named ? d.mask : d.group) & (mode >> 3) & 7;
      n.mode = (((d.user ?? 7) & (mode >> 6)) << 6) | (mask << 3) | ((d.other ?? 0) & mode & 7);
      if (named) n.acl = { users: new Map(d.users), groups: new Map(d.groups), group: d.group, mask };
      if (kind === "d") n.dacl = cloneAcl(d);
    } else n.mode = mode & ~who.umask;
    if (kind === "d" && dir.mode & 0o2000) n.mode |= 0o2000;
    this.attach(dir, name, n);
    return n;
  }

  /** open(2) for writing: the file, created or emptied. */
  openWrite(path: string, who: Who, append: boolean, mode = 0o666): Inode {
    let n: Inode | null = null;
    try {
      n = this.get(path, who);
    } catch (e) {
      if (!(e instanceof FsError) || e.message !== ENOENT || path.endsWith("/")) throw e;
    }
    if (n) {
      if (n.kind === "d") throw new FsError(EISDIR);
      if (!this.can(n, who.user, W)) throw new FsError(EACCES);
      if (n.attrs.has("i") || (n.attrs.has("a") && !append)) throw new FsError(EPERM);
      if (!append) n.data = "";
      n.mtime = this.now();
      return n;
    }
    // A dangling link: the file is created where it points.
    const link = this.peek(path, who, false);
    if (link?.kind === "l") {
      const at = this.parent(path, who);
      return this.openWrite(link.target.startsWith("/") ? link.target : joinPath(at.path, link.target), who, append, mode);
    }
    const { dir, name } = this.parent(path, who);
    return this.create(dir, name, "f", mode, who);
  }

  read(path: string, who: Who): string {
    const n = this.get(path, who);
    if (!this.can(n, who.user, R)) throw new FsError(EACCES);
    if (n.kind === "d") throw new FsError(EISDIR);
    return n.data;
  }

  /** A folder's entries, which takes its `r`. */
  list(n: Inode, who: Who): [string, Inode][] {
    if (!this.can(n, who.user, R)) throw new FsError(EACCES);
    return [...n.entries];
  }

  mkdir(path: string, who: Who, mode = 0o777): Inode {
    if (this.peek(path, who, false)) throw new FsError(EEXIST);
    const { dir, name } = this.parent(path, who);
    return this.create(dir, name, "d", mode, who);
  }

  symlink(target: string, path: string, who: Who): Inode {
    const { dir, name } = this.parent(path, who);
    if (dir.entries.has(name)) throw new FsError(EEXIST);
    const n = this.create(dir, name, "l", 0o777, who);
    n.target = target;
    return n;
  }

  link(from: string, path: string, who: Who) {
    const n = this.get(from, who, false);
    const { dir, name } = this.parent(path, who);
    if (dir.entries.has(name)) throw new FsError(EEXIST);
    // fs.protected_hardlinks: only on one's own files, or those one can
    // already read and write.
    const mine = who.user === "root" || n.uid === who.user;
    if (!mine && (n.kind !== "f" || !this.can(n, who.user, R | W) || n.mode & 0o6000)) throw new FsError(EPERM);
    if (n.attrs.has("i") || n.attrs.has("a")) throw new FsError(EPERM);
    this.writableDir(dir, who);
    this.attach(dir, name, n);
    n.nlink++;
  }

  /** May `who` take this name out of its folder? (sticky bit included) */
  private checkRemove(dir: Inode, n: Inode, who: Who) {
    this.writableDir(dir, who);
    if (dir.mode & 0o1000 && who.user !== "root" && n.uid !== who.user && dir.uid !== who.user)
      throw new FsError(EPERM);
    if (dir.attrs.has("a") || n.attrs.has("i") || n.attrs.has("a")) throw new FsError(EPERM);
  }

  private detach(dir: Inode, name: string) {
    const n = dir.entries.get(name)!;
    dir.entries.delete(name);
    dir.mtime = this.now();
    if (n.kind === "d") dir.nlink--;
  }

  unlink(path: string, who: Who) {
    const { dir, name } = this.parent(path, who);
    const n = dir.entries.get(name);
    if (!n) throw new FsError(ENOENT);
    if (n.kind === "d") throw new FsError(EISDIR);
    this.checkRemove(dir, n, who);
    this.detach(dir, name);
    n.nlink--;
  }

  rmdir(path: string, who: Who) {
    const { dir, name } = this.parent(path, who);
    const n = dir.entries.get(name);
    if (!n) throw new FsError(ENOENT);
    if (n.kind !== "d") throw new FsError(ENOTDIR);
    this.checkRemove(dir, n, who);
    if (n.entries.size) throw new FsError(ENOTEMPTY);
    this.detach(dir, name);
  }

  /** rename(2): the same inode under another name. */
  rename(from: string, to: string, who: Who) {
    const a = this.parent(from, who);
    const n = a.dir.entries.get(a.name);
    if (!n) throw new FsError(ENOENT);
    const b = this.parent(to, who);
    const old = b.dir.entries.get(b.name);
    if (old === n) return;
    this.checkRemove(a.dir, n, who);
    if (old) this.checkRemove(b.dir, old, who);
    else this.writableDir(b.dir, who);
    if (old) {
      if (old.kind === "d" && old.entries.size) throw new FsError(ENOTEMPTY);
      this.detach(b.dir, b.name);
      old.nlink--;
    }
    this.detach(a.dir, a.name);
    this.attach(b.dir, b.name, n);
  }

  /** The owner (or root) only, and never on an immutable file. */
  checkOwner(n: Inode, who: Who) {
    if (who.user !== "root" && n.uid !== who.user) throw new FsError(EPERM);
    if (n.attrs.has("i") || n.attrs.has("a")) throw new FsError(EPERM);
  }

  chmod(n: Inode, mode: number, who: Who) {
    this.checkOwner(n, who);
    // A group one isn't in can't be lent through SGID.
    if (n.kind === "f" && who.user !== "root" && !USERS[who.user]?.groups.includes(n.gid)) mode &= ~0o2000;
    n.mode = mode;
    // With an ACL, the group digit of the mode is the mask.
    if (n.acl) n.acl.mask = (mode >> 3) & 7;
  }

  chown(n: Inode, uid: string | null, gid: string | null, who: Who) {
    if (n.attrs.has("i") || n.attrs.has("a")) throw new FsError(EPERM);
    if (who.user !== "root") {
      const ok =
        n.uid === who.user && (uid === null || uid === n.uid) && (gid === null || USERS[who.user]?.groups.includes(gid));
      if (!ok) throw new FsError(EPERM);
    }
    if (uid !== null) n.uid = uid;
    if (gid !== null) n.gid = gid;
    // The kernel takes SUID and SGID off a file that changes hands.
    if (n.kind === "f") n.mode &= n.mode & 0o010 ? ~0o6000 : ~0o4000;
  }
}

/** `drwxr-sr-x` */
export function modeString(n: Inode): string {
  const m = n.mode;
  const s = [n.kind === "f" ? "-" : n.kind];
  for (const [shift, bit, set, off] of [
    [6, 0o4000, "s", "S"],
    [3, 0o2000, "s", "S"],
    [0, 0o1000, "t", "T"],
  ] as const) {
    const b = (m >> shift) & 7;
    s.push(b & 4 ? "r" : "-", b & 2 ? "w" : "-", m & bit ? (b & 1 ? set : off) : b & 1 ? "x" : "-");
  }
  return s.join("");
}
export const rwx = (b: number) => `${b & 4 ? "r" : "-"}${b & 2 ? "w" : "-"}${b & 1 ? "x" : "-"}`;

/** The mode `spec` gives a node that has `cur`, or null when it isn't a mode.
 *  Octal, or symbolic clauses (`u+x,g-w,o=`, `g+rwX`, `u+s`, `+t`). */
export function parseMode(spec: string, cur: number, isDir: boolean, umask = 0): number | null {
  if (/^[0-7]{1,5}$/.test(spec)) {
    const v = parseInt(spec, 8);
    if (v > 0o7777) return null;
    // GNU chmod leaves a folder's SUID and SGID alone unless the number names
    // them (or is written with five digits).
    return isDir && spec.length < 5 ? v | (cur & 0o6000) : v;
  }
  let m = cur;
  for (const clause of spec.split(",")) {
    const r = clause.match(/^([ugoa]*)((?:[-+=](?:[rwxXst]*|[ugo]))+)$/);
    if (!r) return null;
    const who = r[1].includes("a") ? "ugo" : r[1];
    for (const op of r[2].matchAll(/([-+=])([rwxXst]*|[ugo])(?=[-+=]|$)/g)) {
      let bits = 0;
      const perms = op[2];
      if (/^[ugo]$/.test(perms)) bits = (m >> { u: 6, g: 3, o: 0 }[perms as "u"]) & 7;
      else {
        if (perms.includes("r")) bits |= 4;
        if (perms.includes("w")) bits |= 2;
        if (perms.includes("x") || (perms.includes("X") && (isDir || m & 0o111))) bits |= 1;
      }
      let set = 0;
      let all = 0;
      for (const [c, shift, sp] of [
        ["u", 6, 0o4000],
        ["g", 3, 0o2000],
        ["o", 0, 0],
      ] as const) {
        if (who && !who.includes(c)) continue;
        set |= bits << shift;
        all |= (7 << shift) | (isDir ? 0 : sp);
        if (perms.includes("s")) set |= sp;
      }
      if (perms.includes("t") && (!who || who.includes("o"))) set |= 0o1000;
      // Without u, g, o or a, the umask's bits are left alone.
      if (!who) set &= ~umask;
      if (op[1] === "+") m |= set;
      else if (op[1] === "-") m &= ~set;
      else m = (m & ~all) | set;
    }
  }
  return m;
}
