import { describe, expect, it } from "vitest";
import { Shell, type Chunk } from "./shell";
import { MISSIONS, buildMachine, checkMission } from "./shell-missions";
import { mergeShell, parseShell } from "./shell-progress";

const NOW = Date.UTC(2027, 0, 2, 11, 0);
const mission = (id: string) => MISSIONS.find((m) => m.id === id)!;
/** A terminal not wide enough to matter, output as plain text. */
const open = (id = "ranger") => {
  const fs = buildMachine(mission(id), () => NOW);
  const sh = new Shell(fs);
  const raw = (line: string) => sh.run(line);
  const plain = (c: Chunk[]) =>
     
    c.map((x) => ("note" in x ? `[${x.note}:${Object.values(x.vars).join(",")}]` : x.s.replace(/\x1b\[\d*m/g, ""))).join("");
  return { fs, sh, raw, $: (line: string) => plain(sh.run(line).chunks) };
};

describe("missions", () => {
  for (const m of MISSIONS) {
    it(`${m.id}: nothing is done at the start, the solutions do it all`, () => {
      const { fs, $ } = open(m.id);
      for (const v of checkMission(m, fs)) expect(v).toBeTypeOf("string");
      m.tasks.forEach((t, i) => {
        for (const l of t.solution.split("\n")) expect($(l)).not.toMatch(/denied|cannot|not permitted|\[/);
        expect(checkMission(m, fs)[i]).toBe(true);
      });
      expect(checkMission(m, fs).every((v) => v === true)).toBe(true);
    });
  }

  it("ranger: one redirection for both streams is refused", () => {
    const { fs, $ } = open();
    $("mkdir -p ~/site/archives; ls /etc /root &> ~/site/archives/liste.txt; touch ~/site/archives/erreurs.txt");
    expect(checkMission(mission("ranger"), fs)[4]).toMatch(/erreurs/);
  });

  it("partage: an ACL the mask cuts down doesn't pass", () => {
    const { fs, $ } = open("partage");
    $("sudo chgrp dev /srv/shared{,/report.txt}; sudo chmod 2770 /srv/shared; sudo setfacl -m u:alice:rw /srv/shared/report.txt");
    expect(checkMission(mission("partage"), fs)[3]).toMatch(/traverser/);
    $("sudo setfacl -m u:alice:x /srv/shared; sudo chmod 640 /srv/shared/report.txt");
    expect(checkMission(mission("partage"), fs)[3]).toMatch(/masque/);
  });

  it("audit: the list may be written after the fix", () => {
    const { fs, $ } = open("audit");
    $("sudo chmod 755 /usr/local/bin/sauvegarde; find /usr -perm /4000 | sort > ~/lab/28/suid");
    expect(checkMission(mission("audit"), fs).slice(0, 2)).toEqual([true, true]);
  });

  it("menage: xargs trips on the name with spaces, -exec doesn't", () => {
    const { $ } = open("menage");
    $("cd /var/backup/backup-015");
    expect($("find . -maxdepth 1 -perm 777 -newermt 2020-01-01 | xargs ls")).toMatch(/cannot access '.\/backup'/);
    expect($("find . -maxdepth 1 -perm 777 -name '*copie*' -exec ls -l {} \\;")).toMatch(/777|rwxrwxrwx/);
  });
});

describe("syntax", () => {
  it("quotes, variables, substitution, braces", () => {
    const { $ } = open();
    expect($(`echo "a  b" 'c $HOME' $HOME "$USER"x \\$x`)).toBe("a  b c $HOME /home/etudiant etudiantx $x\n");
    expect($("echo {a,b}{1..3} x{,y} {}")).toBe("a1 a2 a3 b1 b2 b3 x xy {}\n");
    expect($("X=1; echo $X $(echo in $(whoami)) `pwd`")).toBe("1 in etudiant /home/etudiant\n");
    expect($("echo '' | wc -c")).toBe("1\n");
  });

  it("lists, pipes, status", () => {
    const { $ } = open();
    expect($("false && echo a || echo b; echo $?")).toBe("b\n0\n");
    expect($("ls nope; echo $?")).toBe("ls: cannot access 'nope': No such file or directory\n2\n");
    expect($("(cd /etc; pwd); pwd")).toBe("/etc\n/home/etudiant\n");
    expect($("! false && echo ok")).toBe("ok\n");
    expect($("echo a |")).toBe("");
  });

  it("globs leave hidden names and unmatched patterns alone", () => {
    const { $ } = open();
    $("cd projet");
    expect($("echo *.tmp")).toBe("brouillon.tmp index.html.tmp\n");
    expect($("echo .*.tmp '*.tmp' *.zip")).toBe(".cache.tmp *.tmp *.zip\n");
  });

  it("the order of redirections counts", () => {
    const { $ } = open();
    expect($("ls nope > f 2>&1; cat f")).toMatch(/cannot access/);
    expect($("ls nope 2>&1 > f")).toMatch(/cannot access/);
    expect($("cat f")).toBe("");
    expect($("echo a > f; echo b >> f; cat < f | sort -r")).toBe("b\na\n");
    expect($("sort f > f; wc -c f")).toBe("0 f\n");
  });

  it("the shell opens the file, not sudo", () => {
    const { $ } = open();
    expect($("sudo echo x > /etc/motd")).toBe("bash: /etc/motd: Permission denied\n");
    expect($("echo x | sudo tee /etc/motd > /dev/null; cat /etc/motd")).toBe("x\n");
    expect($("sudo bash -c 'echo y > /etc/motd'; cat /etc/motd")).toBe("y\n");
  });

  it("says what it doesn't simulate, and asks for the end of a line", () => {
    const { $, raw } = open();
    expect($("vim x")).toBe("[editor:vim]");
    expect($("tar -xf a")).toBe("[command:tar]");
    expect($("ls --zero")).toBe("[option:ls,--zero]");
    expect($("for f in *; do echo; done")).toBe("[syntax:for]");
    expect($("cat")).toBe("[stdin:cat]");
    expect($("foo")).toBe("bash: foo: command not found\n");
    expect($("echo a ; ; echo b")).toMatch(/syntax error near unexpected token `;'|a\nb/);
    expect($("| ls")).toBe("bash: syntax error near unexpected token `|'\n");
    expect(raw("echo 'a").incomplete).toBe(true);
    expect(raw("echo 'a\nb'").chunks).toEqual([{ s: "a\nb\n" }]);
  });

  it("no name of Object.prototype is a command", () => {
    const { $ } = open();
    expect($("constructor; toString; echo $constructor")).toMatch(/constructor: command not found/);
  });
});

describe("permissions", () => {
  it("modes, the way chmod reads them", () => {
    const { $ } = open();
    const mode = (m: string, from = "644") => $(`touch f; chmod ${from} f; chmod ${m} f; stat -c %a f`).trim();
    expect(mode("u+x,g-r,o=")).toBe("700");
    expect(mode("a+X")).toBe("644");
    expect(mode("a+X", "744")).toBe("755");
    expect(mode("u+s,g+s", "755")).toBe("6755");
    expect(mode("g=u", "740")).toBe("770");
    expect(mode("-x", "755")).toBe("644");
    expect(mode("+w", "444")).toBe("644");
    expect(mode("9")).toMatch(/invalid mode: ‘9’/);
    // A number of four digits leaves a folder's SGID in place (GNU).
    expect($("mkdir d; chmod 2770 d; chmod 755 d; stat -c %a d; chmod 00755 d; stat -c %a d")).toBe("2755\n755\n");
  });

  it("umask, and the SGID a folder passes on", () => {
    const { $ } = open("partage");
    expect($("umask 027; touch a; mkdir b; stat -c '%a' a b")).toBe("640\n750\n");
    $("sudo mkdir /srv/x; sudo chgrp dev /srv/x; sudo chmod 2770 /srv/x; cd /srv/x; touch f; mkdir g");
    expect($("stat -c '%n %G %A' f g")).toBe("f dev -rw-r-----\ng dev drwxr-s---\n");
  });

  it("the sticky bit protects the others' files", () => {
    const { $ } = open("partage");
    expect($("sudo chmod +t /srv/depot; rm /srv/depot/photo-de-bob.jpg")).toBe(
      "rm: cannot remove '/srv/depot/photo-de-bob.jpg': Operation not permitted\n",
    );
    expect($("sudo chmod -t /srv/depot; rm /srv/depot/photo-de-bob.jpg; ls /srv/depot")).toBe("");
  });

  it("the immutable bit stops root", () => {
    const { $ } = open("liens");
    $("sudo chattr +i /etc/resolv.conf");
    expect($("sudo rm -f /etc/resolv.conf")).toMatch(/Operation not permitted/);
    expect($("echo x | sudo tee -a /etc/resolv.conf")).toMatch(/Operation not permitted/);
    expect($("lsattr /etc/resolv.conf")).toBe("----i---------e------- /etc/resolv.conf\n");
    expect($("chattr -i /etc/resolv.conf")).toMatch(/Operation not permitted while setting flags/);
  });

  it("ACLs: mask, effective rights, defaults", () => {
    const { $ } = open("partage");
    $("sudo setfacl -m u:alice:rw /srv/shared/report.txt");
    expect($("ls -l /srv/shared/report.txt")).toMatch(/^-rw-rw-r--\+ /);
    expect($("sudo chmod g=r /srv/shared/report.txt; getfacl -c /srv/shared/report.txt")).toBe(
      "user::rw-\nuser:alice:rw-\t\t\t#effective:r--\ngroup::r--\nmask::r--\nother::r--\n\n",
    );
    $("sudo setfacl -d -m g:dev:rwx /srv/shared; sudo touch /srv/shared/n");
    expect($("getfacl -c /srv/shared/n")).toBe("user::rw-\ngroup::r-x\t\t\t#effective:r--\ngroup:dev:rwx\t\t\t#effective:rw-\nmask::rw-\nother::r--\n\n");
    expect($("sudo setfacl -b /srv/shared/report.txt; ls -l /srv/shared/report.txt")).toMatch(/^-rw-r--r-- /);
    expect($("setfacl -m u:zoe:r /srv/shared")).toBe("setfacl: Option -m: Invalid argument near character 3\n");
  });

  it("hard links share the inode, symbolic ones a path", () => {
    const { $ } = open("liens");
    expect($("ln /etc/passwd p")).toBe("ln: failed to create hard link 'p' => '/etc/passwd': Operation not permitted\n");
    expect($("echo a > f; ln f g; echo b >> g; cat f; rm f; cat g; stat -c %h g")).toBe("a\nb\na\nb\n1\n");
    expect($("ln -s g l; rm g; cat l; readlink l")).toBe("cat: l: No such file or directory\ng\n");
    expect($("cd /srv/app; ln -s releases/v2 v; cd v; pwd; pwd -P; cat ../../app/releases/v2/app.conf")).toContain("/srv/app/v\n/srv/app/releases/v2\n");
  });

  it("sudo -i opens a shell, exit closes it", () => {
    const { sh, $ } = open();
    expect(sh.prompt()).toBe("etudiant@jardin:~$ ");
    $("sudo -i");
    expect(sh.prompt()).toBe("root@jardin:~# ");
    expect($("ls /root; whoami")).toBe("root\n");
    $("exit");
    expect($("sudo -u alice whoami; su")).toBe("alice\nsu: Authentication failure\n");
    expect($("sudo cd /root")).toBe("sudo: cd: command not found\n");
  });
});

describe("commands", () => {
  it("find", () => {
    const { $ } = open("menage");
    $("cd /var/backup/backup-015");
    const n = (e: string) => Number($(`find . -maxdepth 1 -type f ${e} | wc -l`));
    expect(n("")).toBe(40);
    expect(n("-size -3k") + n("-size +3k") + n("-size 3k")).toBe(40);
    expect(n("-newermt 01/01/2020") + n("! -newermt 01/01/2020")).toBe(40);
    expect(n("\\( -size -3k -o -size +10k \\) -perm 777")).toBe(n("-size -3k -perm 777") + n("-size +10k -perm 777"));
    expect($("find /etc -name hostname -o -name hosts")).toBe("/etc/hostname\n/etc/hosts\n");
    expect($("find . -foo")).toBe("find: unknown predicate `-foo'\n");
    expect($("find . -name x -exec ls {}")).toBe("find: missing argument to `-exec'\n");
    expect($("find /root")).toBe("/root\nfind: ‘/root’: Permission denied\n");
  });

  it("cp, mv, rm refuse what GNU refuses", () => {
    const { $ } = open();
    expect($("cp projet x")).toBe("cp: -r not specified; omitting directory 'projet'\n");
    expect($("cp -r projet projet/y")).toBe("cp: cannot copy a directory, 'projet', into itself, 'projet/y'\n");
    expect($("mv projet projet/z")).toBe("mv: cannot move 'projet' to a subdirectory of itself, 'projet/z'\n");
    expect($("rm projet")).toBe("rm: cannot remove 'projet': Is a directory\n");
    expect($("sudo rm -rf /")).toMatch(/dangerous to operate recursively/);
    expect($("cp -r projet p2; rm -r p2/.cache.tmp; ls -A p2 | wc -l; rm -rf p2; ls")).toBe("6\nprojet\n");
  });

  it("text tools", () => {
    const { $ } = open();
    expect($("grep -c bash /etc/passwd; cut -d: -f1 /etc/passwd | sort | head -n 2")).toBe("4\nalice\nbob\n");
    expect($("grep -E '^(root|bob):' /etc/passwd | awk -F: '{print $1, $3}'")).toBe("root 0\nbob 1002\n");
    expect($("printf 'b\\na\\nb\\n' | sort | uniq -c")).toBe("      1 a\n      2 b\n");
    expect($("ls -i /etc/hostname | awk '{print $1}'")).toBe($("stat -c %i /etc/hostname"));
  });

  it("Tab completes commands, paths and spaces", () => {
    const { sh, $ } = open();
    expect(sh.complete("who").line).toBe("whoami ");
    expect(sh.complete("cat proj").line).toBe("cat projet/");
    expect(sh.complete("cat projet/index").line).toBe("cat projet/index.html");
    expect(sh.complete("cat projet/index").choices).toHaveLength(2);
    expect(sh.complete("sudo chm").line).toBe("sudo chmod ");
    $("touch 'un deux'");
    expect(sh.complete("rm un").line).toBe("rm un\\ deux ");
    expect(sh.complete("rm un\\ d").line).toBe("rm un\\ deux ");
    // A run of escapes is read in one way only: no exponential backtracking.
    const long = `echo ${"\\!".repeat(200)} `;
    const t = performance.now();
    sh.complete(long);
    expect(performance.now() - t).toBeLessThan(500);
  });
});

it("progress: junk is dropped, the earliest date is kept", () => {
  expect(parseShell('{"ranger":5,"x y":3,"liens":"2","__proto__":1}')).toEqual({ ranger: 5 });
  expect(parseShell("[")).toEqual({});
  expect(mergeShell({ a: 5, b: 1 }, { a: 2, c: 9 })).toEqual({ a: 2, b: 1, c: 9 });
});
