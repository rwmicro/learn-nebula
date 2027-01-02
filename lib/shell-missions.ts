// The missions of the training terminal (/terminal/): LFCS exercises, each
// beside the note it practises (q14, q29, q28, q09 of the vault). A mission
// builds its machine, asks for a few results, and checks them on the file
// system: what was typed doesn't count, only what it left behind, as in the
// exam. The texts are in French, like the notes; `code` in backquotes.

import { Fs, GROUPS, USERS, dirname, type Inode, type Who } from "./shell-fs";

/** What a check found: done, or why not (in French, in the learner's terms). */
export type Verdict = true | string;

export interface Task {
  text: string;
  hint: string;
  /** Commands that do it, one per line. */
  solution: string;
  check(m: Look): Verdict;
}

export interface Mission {
  id: string;
  title: string;
  /** One line on the card. */
  lead: string;
  /** The situation, shown above the tasks. */
  story: string;
  /** What it trains, as commands. */
  tools: string[];
  /** The note it goes with, by the end of its slug. */
  note: string;
  tasks: Task[];
  build(s: Seed): void;
}

const ROOT: Who = { user: "root", cwd: "/", umask: 0o022 };
const HOME = USERS.etudiant.home;

// ------------------------------------------------------------ the machine

interface Props {
  mode?: number;
  /** `user:group` */
  own?: string;
  data?: string;
  /** Last change, in days before now, or a date. */
  age?: number;
  date?: string;
}

/** Writes the starting state, as root and without any check. */
export class Seed {
  constructor(public fs: Fs) {}

  private finish(n: Inode, p: Props, mode: number) {
    n.mode = p.mode ?? mode;
    const [u, g] = (p.own ?? "root:root").split(":");
    n.uid = u;
    n.gid = g;
    if (p.age !== undefined) n.mtime = this.fs.now() - p.age * 86400000;
    if (p.date) n.mtime = Date.parse(`${p.date}T09:30:00Z`);
  }

  dir(path: string, p: Props = {}): this {
    if (!this.fs.peek(dirname(path), ROOT)) this.dir(dirname(path), { own: p.own });
    this.finish(this.fs.peek(path, ROOT) ?? this.fs.mkdir(path, ROOT), p, 0o755);
    return this;
  }

  file(path: string, p: Props = {}): this {
    if (!this.fs.peek(dirname(path), ROOT)) this.dir(dirname(path), { own: p.own });
    const n = this.fs.openWrite(path, ROOT, false);
    n.data = p.data ?? "";
    this.finish(n, p, 0o644);
    return this;
  }

  link(path: string, target: string, own = "root:root"): this {
    const n = this.fs.symlink(target, path, ROOT);
    this.finish(n, { own }, 0o777);
    return this;
  }
}

/** What every machine has: accounts, a few settings, the programs. */
function base(s: Seed) {
  const passwd = [
    ...Object.entries(USERS).map(
      ([n, u]) => `${n}:x:${u.uid}:${u.gid}::${u.home}:${n === "www-data" ? "/usr/sbin/nologin" : "/bin/bash"}`,
    ),
  ];
  const group = Object.entries(GROUPS).map(
    ([g, id]) =>
      `${g}:x:${id}:${Object.entries(USERS)
        .filter(([, u]) => u.groups.includes(g) && u.groups[0] !== g)
        .map(([n]) => n)
        .join(",")}`,
  );
  s.dir("/etc", { age: 40 })
    .file("/etc/passwd", { data: `${passwd.join("\n")}\n`, age: 30 })
    .file("/etc/group", { data: `${group.join("\n")}\n`, age: 30 })
    .file("/etc/shadow", { data: "root:!:20000::::::\n", mode: 0o640, age: 30 })
    .file("/etc/hostname", { data: "jardin\n", age: 40 })
    .file("/etc/hosts", { data: "127.0.0.1\tlocalhost\n127.0.1.1\tjardin\n", age: 40 })
    .file("/etc/resolv.conf", { data: "nameserver 9.9.9.9\nnameserver 149.112.112.112\n", age: 12 })
    .dir("/usr/bin", { age: 60 })
    .dir("/tmp", { mode: 0o1777 })
    .dir("/var/log", { age: 2 })
    .dir("/root", { mode: 0o700, age: 20 })
    .dir("/home")
    .dir("/home/etudiant", { mode: 0o750, own: "etudiant:etudiant" })
    .dir("/home/alice", { mode: 0o750, own: "alice:alice" })
    .dir("/home/bob", { mode: 0o750, own: "bob:bob" });
  for (const b of ["ls", "cat", "cp", "mv", "rm", "find", "grep", "chmod", "chown", "ln"])
    s.file(`/usr/bin/${b}`, { mode: 0o755, data: "\x7fELF", age: 60 });
  // The programs that are SUID on any Debian.
  for (const b of ["passwd", "su", "sudo", "mount", "umount", "chsh"])
    s.file(`/usr/bin/${b}`, { mode: 0o4755, data: "\x7fELF", age: 60 });
  s.link("/bin", "usr/bin");
}

export function buildMachine(m: Mission, now: () => number = Date.now): Fs {
  const fs = new Fs(now);
  const s = new Seed(fs);
  base(s);
  m.build(s);
  return fs;
}

// -------------------------------------------------------------- the checks

/** The file system as the checks read it: by root, without changing it. */
export class Look {
  constructor(public fs: Fs) {}
  /** The node, links followed. */
  at(path: string): Inode | null {
    return this.fs.peek(path, ROOT);
  }
  /** The name itself, a link included. */
  raw(path: string): Inode | null {
    return this.fs.peek(path, ROOT, false);
  }
  text(path: string): string | null {
    const n = this.at(path);
    return n?.kind === "f" ? n.data : null;
  }
  can(user: string, path: string, bits: number): boolean {
    const n = this.fs.peek(path, { user, cwd: "/", umask: 0o022 });
    return !!n && this.fs.can(n, user, bits);
  }
  names(path: string, kind: Inode["kind"] = "f"): string[] {
    return [...(this.at(path)?.entries ?? [])].filter(([, n]) => n.kind === kind).map(([k]) => k);
  }
}

const short = (p: string) => (p.startsWith(`${HOME}/`) ? `~${p.slice(HOME.length)}` : p);
const missing = (p: string) => `\`${short(p)}\` n'existe pas.`;
const octal = (n: Inode) => n.mode.toString(8);
/** The first reason that holds, or true. */
const first = (...v: (string | false | null | undefined)[]): Verdict => v.find((x): x is string => !!x) ?? true;
const list = (names: string[], max = 3) =>
  names.slice(0, max).map((n) => `\`${n}\``).join(", ") + (names.length > max ? ` et ${names.length - max} autre${names.length - max > 1 ? "s" : ""}` : "");

// ------------------------------------------------- mission 1: files, streams

const PAGE = "<!doctype html>\n<title>Mon jardin</title>\n<link rel=\"stylesheet\" href=\"css/style.css\">\n<h1>Mon jardin</h1>\n";
const STYLE = "body { font-family: serif; margin: 2rem; }\n";
const NOTES = "À faire : mettre le site en ligne avant vendredi.\n";

const ranger: Mission = {
  id: "ranger",
  title: "Ranger un projet",
  lead: "Créer, copier, déplacer, supprimer, et séparer les résultats des erreurs.",
  story:
    "Le dossier `~/projet` est en vrac. Prépare `~/site`, la version propre, puis garde une trace de ce qu'une commande affiche et de ce qu'elle refuse.",
  tools: ["mkdir", "cp", "mv", "rm", ">", "2>"],
  note: "certifications/lfcs/q14-output-redirection",
  build(s) {
    const own = "etudiant:etudiant";
    const d = `${HOME}/projet`;
    s.dir(d, { own, age: 1 })
      .file(`${d}/index.html`, { own, data: PAGE, age: 3 })
      .file(`${d}/style.css`, { own, data: STYLE, age: 3 })
      .file(`${d}/notes.txt`, { own, data: NOTES, age: 2 })
      .file(`${d}/brouillon.tmp`, { own, data: "essai 1\n", age: 5 })
      .file(`${d}/index.html.tmp`, { own, data: "<h1>Jardin</h1>\n", age: 9 })
      .file(`${d}/.cache.tmp`, { own, data: "…\n", age: 9 })
      .file(`${d}/modele.tmpl`, { own, data: "{{ titre }}\n", age: 4 });
  },
  tasks: [
    {
      text: "Crée les dossiers `~/site/public/css` et `~/site/archives`.",
      hint: "`mkdir` refuse de créer un dossier dont le parent n'existe pas, sauf avec `-p` (parents).",
      solution: "mkdir -p ~/site/public/css ~/site/archives",
      check: (m) =>
        first(
          m.at(`${HOME}/site/public/css`)?.kind !== "d" && missing(`${HOME}/site/public/css`),
          m.at(`${HOME}/site/archives`)?.kind !== "d" && missing(`${HOME}/site/archives`),
        ),
    },
    {
      text: "Copie `index.html` dans `~/site/public` et `style.css` dans `~/site/public/css`. Les originaux restent en place.",
      hint: "`cp source dossier/` garde le nom du fichier. Le `/` final évite de créer par erreur un fichier du nom du dossier.",
      solution: "cp ~/projet/index.html ~/site/public/\ncp ~/projet/style.css ~/site/public/css/",
      check: (m) =>
        first(
          m.text(`${HOME}/site/public/index.html`) === null && missing(`${HOME}/site/public/index.html`),
          m.text(`${HOME}/site/public/css/style.css`) === null && missing(`${HOME}/site/public/css/style.css`),
          m.text(`${HOME}/site/public/index.html`) !== PAGE && "`index.html` n'a plus son contenu d'origine.",
          m.text(`${HOME}/site/public/css/style.css`) !== STYLE && "`style.css` n'a plus son contenu d'origine.",
          m.text(`${HOME}/projet/index.html`) !== PAGE && "L'original `~/projet/index.html` a disparu ou changé.",
          m.text(`${HOME}/projet/style.css`) !== STYLE && "L'original `~/projet/style.css` a disparu ou changé.",
        ),
    },
    {
      text: "Déplace `~/projet/notes.txt` vers `~/site/LISEZMOI.txt` (déplacé et renommé, pas copié).",
      hint: "Sous Unix, renommer et déplacer sont la même opération : `mv ancien nouveau`.",
      solution: "mv ~/projet/notes.txt ~/site/LISEZMOI.txt",
      check: (m) =>
        first(
          m.text(`${HOME}/site/LISEZMOI.txt`) === null && missing(`${HOME}/site/LISEZMOI.txt`),
          m.text(`${HOME}/site/LISEZMOI.txt`) !== NOTES && "`LISEZMOI.txt` n'a pas le contenu de `notes.txt`.",
          m.raw(`${HOME}/projet/notes.txt`) && "`~/projet/notes.txt` est toujours là : il fallait le déplacer.",
        ),
    },
    {
      text: "Supprime les fichiers `.tmp` de `~/projet`, y compris celui qui est caché, et rien d'autre.",
      hint: "`*.tmp` ne voit pas les noms qui commencent par un point : il faut aussi `.*.tmp`. Regarde avec `ls -a` avant et après.",
      solution: "rm ~/projet/*.tmp ~/projet/.*.tmp",
      check: (m) => {
        const left = m.names(`${HOME}/projet`);
        const tmp = left.filter((n) => n.endsWith(".tmp"));
        const lost = ["index.html", "style.css", "modele.tmpl"].filter((n) => !left.includes(n));
        return first(tmp.length > 0 && `Il reste ${list(tmp)} dans \`~/projet\`.`, lost.length > 0 && `${list(lost)} a été supprimé aussi.`);
      },
    },
    {
      text: "Lance `ls /etc /root` une seule fois : le résultat dans `~/site/archives/liste.txt`, les erreurs dans `~/site/archives/erreurs.txt`. Sans `sudo`.",
      hint: "`>` redirige la sortie normale (1), `2>` la sortie d'erreur (2). Les deux peuvent se suivre sur la même ligne.",
      solution: "ls /etc /root > ~/site/archives/liste.txt 2> ~/site/archives/erreurs.txt",
      check: (m) => {
        const out = m.text(`${HOME}/site/archives/liste.txt`);
        const err = m.text(`${HOME}/site/archives/erreurs.txt`);
        return first(
          out === null && missing(`${HOME}/site/archives/liste.txt`),
          err === null && missing(`${HOME}/site/archives/erreurs.txt`),
          /denied/.test(out ?? "") && "`liste.txt` contient aussi les erreurs : la sortie 2 doit aller ailleurs.",
          !/^hostname$/m.test(out ?? "") && "`liste.txt` ne contient pas la liste de `/etc`.",
          !/\/root.*Permission denied/.test(err ?? "") && "`erreurs.txt` ne contient pas le refus sur `/root`.",
          /^hostname$/m.test(err ?? "") && "`erreurs.txt` contient aussi la liste.",
        );
      },
    },
  ],
};

// ---------------------------------------------------------- mission 2: links

const L29 = `${HOME}/lab/29`;
const liens: Mission = {
  id: "liens",
  title: "Liens, inodes et verrou",
  lead: "Lien dur, lien symbolique, numéro d'inode, et un fichier que même root ne modifie pas.",
  story:
    "L'application de `/srv/app` a été mise à jour, mais son lien `current` pointe encore vers une version effacée. Entraîne-toi d'abord dans `~/lab/29`.",
  tools: ["ln", "ln -s", "stat", "readlink", "chattr"],
  note: "certifications/lfcs/q29-links-and-file-attributes",
  build(s) {
    const own = "etudiant:etudiant";
    s.dir(L29, { own })
      .dir("/srv/app", { own })
      .dir("/srv/app/releases", { own })
      .dir("/srv/app/releases/v2", { own, age: 1 })
      .file("/srv/app/releases/v2/app.conf", { own, data: "version=2\n", age: 1 })
      .link("/srv/app/current", "releases/v1", own);
  },
  tasks: [
    {
      text: "Crée le lien dur `~/lab/29/hard-passwd` vers `/etc/passwd`.",
      hint: "`ln cible nom`. Le fichier appartient à root : sans `sudo`, le noyau refuse (`Operation not permitted`).",
      solution: "sudo ln /etc/passwd ~/lab/29/hard-passwd",
      check: (m) => {
        const n = m.raw(`${L29}/hard-passwd`);
        return first(
          !n && missing(`${L29}/hard-passwd`),
          n?.kind === "l" && "`hard-passwd` est un lien symbolique, pas un lien dur.",
          n !== m.raw("/etc/passwd") && "`hard-passwd` n'a pas le même inode que `/etc/passwd` : c'est une copie.",
        );
      },
    },
    {
      text: "Crée le lien symbolique `~/lab/29/soft-passwd` vers `/etc/passwd`.",
      hint: "`-s` pour symbolique. Un lien symbolique retient un chemin : écris-le en entier, depuis `/`.",
      solution: "ln -s /etc/passwd ~/lab/29/soft-passwd",
      check: (m) => {
        const n = m.raw(`${L29}/soft-passwd`);
        return first(
          !n && missing(`${L29}/soft-passwd`),
          n?.kind !== "l" && "`soft-passwd` n'est pas un lien symbolique.",
          m.at(`${L29}/soft-passwd`) !== m.at("/etc/passwd") && `\`soft-passwd\` mène à \`${n?.target}\`, pas à \`/etc/passwd\`.`,
        );
      },
    },
    {
      text: "Écris le numéro d'inode de `/etc/hostname`, et rien d'autre, dans `~/lab/29/inode`.",
      hint: "`ls -i` affiche le numéro et le nom ; `stat -c %i` le numéro seul.",
      solution: "stat -c %i /etc/hostname > ~/lab/29/inode",
      check: (m) => {
        const got = m.text(`${L29}/inode`);
        const want = String(m.at("/etc/hostname")?.ino);
        return first(
          got === null && missing(`${L29}/inode`),
          got?.trim() !== want &&
            (got?.includes(want) ? "Le bon numéro y est, mais pas seul." : "`~/lab/29/inode` ne contient pas l'inode de `/etc/hostname`."),
        );
      },
    },
    {
      text: "Répare `/srv/app/current` : le lien doit mener à `/srv/app/releases/v2`.",
      hint: "`ls -l /srv/app` montre où il pointe. `ln -s` refuse un nom déjà pris : `-f` le remplace, et `-n` évite d'entrer dans le dossier visé. Un chemin relatif se lit depuis le dossier du lien.",
      solution: "ln -sfn releases/v2 /srv/app/current",
      check: (m) => {
        const n = m.raw("/srv/app/current");
        return first(
          !n && missing("/srv/app/current"),
          n?.kind !== "l" && "`/srv/app/current` n'est plus un lien symbolique.",
          !m.at("/srv/app/current") && `\`current\` pointe vers \`${n?.target}\`, qui n'existe pas vu de \`/srv/app\`.`,
          m.at("/srv/app/current") !== m.at("/srv/app/releases/v2") && `\`current\` mène à \`${n?.target}\`, pas à \`releases/v2\`.`,
        );
      },
    },
    {
      text: "Verrouille `/etc/resolv.conf` : même root ne doit plus pouvoir le modifier ni le supprimer. Son contenu ne change pas.",
      hint: "Les permissions n'arrêtent pas root. L'attribut `i` (immuable) de `chattr`, si. `lsattr` le montre.",
      solution: "sudo chattr +i /etc/resolv.conf",
      check: (m) => {
        const n = m.raw("/etc/resolv.conf");
        return first(
          !n && missing("/etc/resolv.conf"),
          !n?.data.startsWith("nameserver 9.9.9.9") && "Le contenu de `/etc/resolv.conf` a changé.",
          !n?.attrs.has("i") && "`/etc/resolv.conf` n'a pas l'attribut `i`.",
        );
      },
    },
  ],
};

// --------------------------------------------------- mission 3: shared folder

const partage: Mission = {
  id: "partage",
  title: "Un dossier partagé",
  lead: "SGID, droits du groupe, ACL pour une personne de plus, sticky bit.",
  story:
    "L'équipe `dev` (toi et bob) travaille dans `/srv/shared`. Alice, qui n'est pas de l'équipe, doit seulement corriger `report.txt`. `/srv/depot` sert à tout le monde.",
  tools: ["chgrp", "chmod 2770", "setfacl", "getfacl", "chmod +t"],
  note: "certifications/lfcs/q28-permissions-and-acl",
  build(s) {
    s.dir("/srv/shared", { age: 6 })
      .file("/srv/shared/report.txt", { data: "Rapport du trimestre\n", age: 6 })
      .dir("/srv/depot", { mode: 0o777, age: 6 })
      .file("/srv/depot/photo-de-bob.jpg", { own: "bob:bob", data: "JFIF\n", age: 2 });
  },
  tasks: [
    {
      text: "Donne `/srv/shared` au groupe `dev`, et fais en sorte que tout nouveau fichier créé dedans hérite de ce groupe.",
      hint: "Un fichier prend d'ordinaire le groupe principal de son auteur. Le bit SGID (`g+s`, ou le 2 de `2770`) posé sur le dossier change cela.",
      solution: "sudo chgrp dev /srv/shared\nsudo chmod g+s /srv/shared",
      check: (m) => {
        const n = m.at("/srv/shared");
        return first(
          !n && missing("/srv/shared"),
          n?.gid !== "dev" && `Le groupe de \`/srv/shared\` est \`${n?.gid}\`, pas \`dev\`.`,
          !(n && n.mode & 0o2000) && "Le bit SGID n'est pas posé : un nouveau fichier n'hériterait pas de `dev`.",
        );
      },
    },
    {
      text: "Dans `/srv/shared`, le groupe `dev` peut tout faire (lire, créer, entrer) ; les autres, rien du tout.",
      hint: "7 pour le propriétaire, 7 pour le groupe, 0 pour les autres. `ls -ld /srv/shared` doit commencer par `drwxrws---`.",
      solution: "sudo chmod 2770 /srv/shared",
      check: (m) => {
        const n = m.at("/srv/shared");
        return first(
          !n && missing("/srv/shared"),
          !m.can("bob", "/srv/shared", 7) && `bob, du groupe \`dev\`, n'a pas tous les droits sur le dossier (mode ${n && octal(n)}).`,
          !!n && (n.mode & 7) !== 0 && `Les autres ont encore des droits sur le dossier (mode ${octal(n)}).`,
        );
      },
    },
    {
      text: "`report.txt` : le groupe `dev` le lit et l'écrit, les autres ne peuvent pas le lire.",
      hint: "Le SGID ne vaut que pour les fichiers créés après lui : `report.txt` appartient encore au groupe root.",
      solution: "sudo chgrp dev /srv/shared/report.txt\nsudo chmod 660 /srv/shared/report.txt",
      check: (m) => {
        const n = m.at("/srv/shared/report.txt");
        return first(
          !n && missing("/srv/shared/report.txt"),
          n?.gid !== "dev" && `Le groupe de \`report.txt\` est \`${n?.gid}\`, pas \`dev\`.`,
          !!n && !m.fs.can(n, "bob", 6) && "bob, du groupe `dev`, ne peut pas lire et écrire `report.txt`.",
          !!n && (n.mode & 7) !== 0 && `Les autres ont encore des droits sur \`report.txt\` (mode ${octal(n)}).`,
        );
      },
    },
    {
      text: "Avec des ACL, laisse alice lire et écrire `report.txt`. Elle doit pouvoir traverser `/srv/shared`, mais pas y créer de fichiers.",
      hint: "Deux ACL : `rw` sur le fichier, et `x` seul sur le dossier, sinon elle n'atteint jamais le fichier. Essaie pour elle : `sudo -u alice cat /srv/shared/report.txt`.",
      solution: "sudo setfacl -m u:alice:rw /srv/shared/report.txt\nsudo setfacl -m u:alice:x /srv/shared",
      check: (m) => {
        const n = m.at("/srv/shared/report.txt");
        const d = m.at("/srv/shared");
        return first(
          !n && missing("/srv/shared/report.txt"),
          !n?.acl?.users.has("alice") && "`report.txt` n'a pas d'ACL au nom d'alice.",
          !!n && !m.fs.can(n, "alice", 6) && "L'ACL d'alice ne lui donne pas `rw` en pratique : regarde le masque avec `getfacl`.",
          !!d && !m.fs.can(d, "alice", 1) && "alice ne peut pas traverser `/srv/shared` : elle n'atteint pas le fichier.",
          !!d && m.fs.can(d, "alice", 2) && "alice peut créer des fichiers dans `/srv/shared` : c'est trop.",
        );
      },
    },
    {
      text: "`/srv/depot` : tout le monde peut y déposer, mais personne ne peut supprimer le fichier d'un autre.",
      hint: "C'est le réglage de `/tmp` : compare avec `ls -ld /tmp`. Le `t` à la fin est le sticky bit.",
      solution: "sudo chmod +t /srv/depot",
      check: (m) => {
        const n = m.at("/srv/depot");
        return first(
          !n && missing("/srv/depot"),
          !m.raw("/srv/depot/photo-de-bob.jpg") && "La photo de bob a disparu de `/srv/depot`.",
          !!n && (n.mode & 0o777) !== 0o777 && `Tout le monde ne peut plus y déposer (mode ${octal(n)}).`,
          !!n && !(n.mode & 0o1000) && `Le sticky bit n'est pas posé (mode ${octal(n)}).`,
        );
      },
    },
  ],
};

// ------------------------------------------------------- mission 4: the audit

const SUID = [..."chsh mount passwd su sudo umount".split(" ").map((b) => `/usr/bin/${b}`), "/usr/local/bin/sauvegarde"];
const WWW = "/var/www/html";
const PAGES = ["index.html", "contact.html", "page d'accueil.html", "css/site.css", "img/logo.svg"];

const audit: Mission = {
  id: "audit",
  title: "Audit de sécurité",
  lead: "Trouver les SUID, fermer un secret, remettre d'aplomb les droits d'un site.",
  story:
    "Quelqu'un a réglé ses problèmes de droits à coups de `chmod 777`. Fais l'inventaire, puis répare sans casser.",
  tools: ["find -perm", "chmod u-s", "chown -R", "find -exec"],
  note: "certifications/lfcs/q28-permissions-and-acl",
  build(s) {
    s.dir(`${HOME}/lab/28`, { own: "etudiant:etudiant" })
      .file("/usr/local/bin/sauvegarde", { mode: 0o4755, data: "#!/bin/sh\ncp -a /var/www /var/backup\n", age: 4 })
      .file("/usr/local/bin/bonjour", { mode: 0o755, data: "#!/bin/sh\necho bonjour\n", age: 8 })
      .file("/etc/app/app.conf", { data: "port=8080\n", age: 8 })
      .file("/etc/app/secret.key", { mode: 0o666, data: "d4f1…\n", age: 8 })
      .dir(WWW, { mode: 0o777 })
      .dir(`${WWW}/css`, { mode: 0o777 })
      .dir(`${WWW}/img`, { mode: 0o777 });
    for (const p of PAGES) s.file(`${WWW}/${p}`, { mode: 0o777, data: `${p}\n`, age: 3 });
  },
  tasks: [
    {
      text: "Écris dans `~/lab/28/suid` le chemin complet de tous les fichiers SUID sous `/usr`, un par ligne.",
      hint: "`-perm 4000` cherche le mode exact 4000 ; `-perm -4000` cherche « au moins ce bit ». Ajoute `-type f`.",
      solution: "find /usr -type f -perm -4000 > ~/lab/28/suid",
      check: (m) => {
        const t = m.text(`${HOME}/lab/28/suid`);
        if (t === null) return missing(`${HOME}/lab/28/suid`);
        const got = t.split("\n").filter(Boolean);
        // Listed after the next task was done: the script is no longer SUID.
        const fixed = !((m.at("/usr/local/bin/sauvegarde")?.mode ?? 0) & 0o4000);
        const lost = SUID.filter((p) => !got.includes(p) && !(fixed && p === "/usr/local/bin/sauvegarde"));
        const extra = got.filter((p) => !SUID.includes(p));
        return first(
          extra.length > 0 && `${list(extra)} : en trop, ou pas un chemin complet.`,
          lost.length > 0 && `Il manque ${list(lost)}.`,
        );
      },
    },
    {
      text: "`/usr/local/bin/sauvegarde` est un simple script : retire-lui le SUID. Tout le monde peut toujours le lancer, seul root le modifie.",
      hint: "`u-s` ne touche que ce bit. Un `chmod 755` convient aussi.",
      solution: "sudo chmod u-s /usr/local/bin/sauvegarde",
      check: (m) => {
        const n = m.at("/usr/local/bin/sauvegarde");
        return first(
          !n && missing("/usr/local/bin/sauvegarde"),
          !!n && n.mode & 0o6000 ? `Le fichier a encore un bit spécial (mode ${octal(n)}).` : null,
          !!n && (n.mode !== 0o755 || n.uid !== "root") && `Le mode attendu est 755, à root ; il est ${octal(n)}, à ${n.uid}.`,
        );
      },
    },
    {
      text: "`/etc/app/secret.key` : lisible et modifiable par root seul.",
      hint: "6 pour le propriétaire (lire 4 + écrire 2), 0 pour les deux autres classes.",
      solution: "sudo chmod 600 /etc/app/secret.key",
      check: (m) => {
        const n = m.at("/etc/app/secret.key");
        return first(
          !n && missing("/etc/app/secret.key"),
          n?.uid !== "root" && `Le propriétaire est \`${n?.uid}\`, pas root.`,
          !!n && n.mode !== 0o600 && `Le mode est ${octal(n)}, pas 600.`,
        );
      },
    },
    {
      text: "`/var/www/html` et tout son contenu appartiennent à l'utilisateur et au groupe `www-data`.",
      hint: "`chown utilisateur:groupe`, et `-R` pour descendre dans les sous-dossiers.",
      solution: "sudo chown -R www-data:www-data /var/www/html",
      check: (m) => {
        const all = ["", "/css", "/img", ...PAGES.map((p) => `/${p}`)].map((p) => WWW + p);
        const lost = all.filter((p) => !m.at(p));
        const bad = all.filter((p) => m.at(p)?.uid !== "www-data" || m.at(p)?.gid !== "www-data");
        return first(lost.length > 0 && `${list(lost)} a disparu.`, bad.length > 0 && `Pas encore à \`www-data:www-data\` : ${list(bad)}.`);
      },
    },
    {
      text: "Dans `/var/www/html`, les dossiers sont en 755 et les fichiers en 644.",
      hint: "`chmod -R` met le même mode partout. Trie avec `find -type d` et `find -type f`, puis `-exec chmod … {} +`. Un nom contient un espace et une apostrophe : `-exec` s'en moque, `xargs` non.",
      solution:
        "sudo find /var/www/html -type d -exec chmod 755 {} +\nsudo find /var/www/html -type f -exec chmod 644 {} +",
      check: (m) => {
        const wrong = (paths: string[], mode: number) => paths.map((p) => WWW + p).filter((p) => m.at(p)?.mode !== mode);
        const d = wrong(["", "/css", "/img"], 0o755);
        const f = wrong(PAGES.map((p) => `/${p}`), 0o644);
        return first(d.length > 0 && `Dossiers pas en 755 : ${list(d)}.`, f.length > 0 && `Fichiers pas en 644 : ${list(f)}.`);
      },
    },
  ],
};

// ------------------------------------------------------ mission 5: clean-up

const BK = "/var/backup/backup-015";
type Kept = "old" | "small" | "large" | "compromised" | "stay";
/** The same forty files every time. None sits near a limit: 3 KiB and 10 KiB
 *  are the lesson, not their rounding. */
const BACKUPS: { name: string; size: number; mode: number; date: string; to: Kept }[] = Array.from({ length: 40 }, (_, i) => {
  const id = String(i + 1).padStart(3, "0");
  const to: Kept = i % 7 === 2 ? "old" : i % 5 === 1 ? "small" : i % 9 === 4 ? "large" : i % 8 === 7 ? "compromised" : "stay";
  // The old ones come in every size and mode: they go first.
  const size = to === "small" ? 300 + i * 37 : to === "large" ? 11000 + i * 90 : to === "old" ? 900 + i * 420 : 4000 + i * 110;
  const mode = to === "compromised" || (to === "old" && i % 2) ? 0o777 : i % 3 ? 0o644 : 0o600;
  const day = String((i % 27) + 1).padStart(2, "0");
  const month = String((i % 12) + 1).padStart(2, "0");
  const date = `${to === "old" ? 2016 + (i % 4) : 2021 + (i % 5)}-${month}-${day}`;
  return { name: to === "compromised" && i === 15 ? `backup ${id} (copie)` : `backup-${id}`, size, mode, date, to };
});
const going = (to: Kept) => BACKUPS.filter((b) => b.to === to).map((b) => b.name);

/** Every backup file under `dir`, by name. */
function sortedInto(m: Look, to: Kept, folder: string): Verdict {
  const want = going(to);
  const got = m.names(`${BK}/${folder}`);
  const extra = got.filter((n) => !want.includes(n));
  const lost = want.filter((n) => !got.includes(n));
  return first(
    m.at(`${BK}/${folder}`)?.kind !== "d" && missing(`${BK}/${folder}`),
    extra.length > 0 && `${list(extra)} ne devrait pas être dans \`${folder}\`.`,
    lost.length > 0 && `Il manque ${list(lost)} dans \`${folder}\`.`,
  );
}

const menage: Mission = {
  id: "menage",
  title: "Le ménage des sauvegardes",
  lead: "Trier quarante fichiers par date, taille et droits, avec find.",
  story:
    "`/var/backup/backup-015` contient quarante fichiers et trois dossiers vides : `small`, `large` et `compromised`. Fais les étapes dans l'ordre, et affiche toujours la liste avant d'agir dessus.",
  tools: ["find -newermt", "find -size", "find -perm", "-exec mv", "wc -l"],
  note: "certifications/lfcs/q09-find-files-with-properties-and-perform-actions",
  build(s) {
    const own = "etudiant:etudiant";
    s.dir(`${HOME}/lab/09`, { own }).dir(BK, { own });
    for (const d of ["small", "large", "compromised"]) s.dir(`${BK}/${d}`, { own });
    const line = "0123456789abcdef0123456789abcdef\n";
    for (const b of BACKUPS)
      s.file(`${BK}/${b.name}`, { own, mode: b.mode, date: b.date, data: line.repeat(Math.ceil(b.size / line.length)).slice(0, b.size) });
  },
  tasks: [
    {
      text: "Supprime les fichiers modifiés avant le 1er janvier 2020.",
      hint: "`-newermt \"2020-01-01\"` garde les plus récents que cette date ; `!` inverse le test. Mets `-type f`, et `-delete` seulement quand la liste est bonne.",
      solution: 'cd /var/backup/backup-015\nfind . -type f ! -newermt "2020-01-01"\nfind . -type f ! -newermt "2020-01-01" -delete',
      check: (m) => {
        const here = ["", "/small", "/large", "/compromised"].flatMap((d) => m.names(BK + d));
        const old = going("old").filter((n) => here.includes(n));
        const lost = BACKUPS.filter((b) => b.to !== "old" && !here.includes(b.name)).map((b) => b.name);
        return first(
          lost.length > 0 && `Des fichiers récents ont disparu : ${list(lost)}. Recommence la mission.`,
          old.length > 0 && `${old.length} fichier${old.length > 1 ? "s" : ""} d'avant 2020 ${old.length > 1 ? "sont" : "est"} encore là.`,
        );
      },
    },
    {
      text: "Déplace les fichiers de moins de 3 Kio dans `small`.",
      hint: "`-size -3k`, et `-maxdepth 1` pour ne pas redescendre dans `small`. `-exec mv {} small/ \\;` agit sur chaque fichier.",
      solution: "cd /var/backup/backup-015\nfind . -maxdepth 1 -type f -size -3k -exec mv {} small/ \\;",
      check: (m) => sortedInto(m, "small", "small"),
    },
    {
      text: "Déplace les fichiers de plus de 10 Kio dans `large`.",
      hint: "Le `+` veut dire « plus que » : `-size +10k`.",
      solution: "cd /var/backup/backup-015\nfind . -maxdepth 1 -type f -size +10k -exec mv {} large/ \\;",
      check: (m) => sortedInto(m, "large", "large"),
    },
    {
      text: "Déplace les fichiers qui ont les droits 777 dans `compromised`.",
      hint: "`-perm 777`, sans `-` ni `/` devant, cherche ce mode exactement. Un des noms contient des espaces.",
      solution: "cd /var/backup/backup-015\nfind . -maxdepth 1 -type f -perm 777 -exec mv {} compromised/ \\;",
      check: (m) => sortedInto(m, "compromised", "compromised"),
    },
    {
      text: "Écris dans `~/lab/09/reste` le nombre de fichiers restés directement dans `backup-015`, sans compter les dossiers.",
      hint: "`find` les affiche un par ligne ; `| wc -l` compte les lignes.",
      solution: "find /var/backup/backup-015 -maxdepth 1 -type f | wc -l > ~/lab/09/reste",
      check: (m) => {
        const got = m.text(`${HOME}/lab/09/reste`);
        const n = going("stay").length;
        return first(
          got === null && missing(`${HOME}/lab/09/reste`),
          m.names(BK).length !== n && "Finis d'abord le tri : il ne reste pas encore les bons fichiers dans `backup-015`.",
          got?.trim() !== String(n) && `\`~/lab/09/reste\` contient « ${got?.trim().slice(0, 20)} », ce n'est pas le bon nombre.`,
        );
      },
    },
  ],
};

export const MISSIONS: Mission[] = [ranger, liens, partage, audit, menage];

/** Each task's verdict on a machine. */
export const checkMission = (m: Mission, fs: Fs): Verdict[] => m.tasks.map((t) => t.check(new Look(fs)));

