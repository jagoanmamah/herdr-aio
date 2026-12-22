// Repo board for Herdr: every git repository under the watched folders in one list, with its
// branch, uncommitted changes and how far it is ahead/behind its upstream, plus a safe "pull all"
// (git pull --ff-only, clean repos only). Data: repos.sh. Settings: <app home>/data/aio-repos.json
// (watched folders, hidden repos, scan depth); without settings it watches the Herdr spaces' folders.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, run, theme, appHome, home, spaces, terminals, agents, shared, checking, window, layout, pickFolder, readTextFile, writeTextFile } from "herdr";

const NAME = "aio-repos";
const script = () => `${appHome()}/mods/${NAME}/repos.sh`;
const settingsPath = () => `${appHome()}/data/${NAME}.json`;
const STATUS_EVERY = 30 * 1000;
const FETCH_EVERY = 15 * 60 * 1000;
const SCAN_EVERY = 10 * 60 * 1000;
const GREEN = "#22c55e", YELLOW = "#facc15", RED = "#ef4444";

// Whether this mod's block is on screen: no hidden node on the way to it, and every stack on the way shows it.
// Hidden stack children keep running in Herdr, so polls skip while this is false. Not in the layout: shown.
function onScreen(mod) {
  const walk = (n, path) => {
    if (!n || typeof n !== "object") return null;
    if (n.content?.mod === mod) return [...path, n];
    for (const c of n.children ?? []) { const f = walk(c, [...path, n]); if (f) return f; }
    return null;
  };
  const path = walk(layout(), []);
  if (!path) return true;
  return path.every((n, i) => !n.hidden && !(n.type === "stack" && n.active && path[i + 1] && n.active !== path[i + 1].id));
}

const TEXT = {
  en: {
    title: "Repositories", pullAll: "Pull all", pulling: "Pulling…", fetching: "Fetching…", addFolder: "+ Folder",
    all: "All", attention: "Needs attention", badFile: "data/aio-repos.json can't be read. Repair or delete it and restart Herdr; until then nothing is saved.", none: "No git repositories found in the watched folders.",
    watched: "Watched folders", fromSpaces: "automatic", remove: "remove", hidden: (n) => `Hidden (${n})`,
    show: "show", hide: "Hide from the list", fetched: (m) => m == null ? "not fetched yet" : m < 1 ? "fetched just now" : `fetched ${m} min ago`,
    summary: (c) => `${c.repos} repos · ${c.dirty} changed · ${c.behind} behind`,
    result: { updated: "updated", uptodate: "up to date", skipped: "skipped", failed: "failed" },
    pullDone: (u, s, f) => `Pull done: ${u} updated, ${s} skipped, ${f} failed`,
    commits: (n) => `${n} commit${n > 1 ? "s" : ""}`,
    reasons: { "no upstream": "no upstream", "uncommitted changes": "uncommitted changes", "rebase/merge in progress": "rebase/merge in progress", "agent working": "an agent is working in it" },
    agentsAbove: (n) => `${n} agent${n > 1 ? "s are" : " is"} working in a folder above these repos. Files they are reading may change; click again to pull anyway.`,
    dirty: "uncommitted files", untracked: "untracked files", ahead: "commits not pushed", behind: "commits to pull",
    noUpstream: "no upstream", detached: "detached HEAD",
    hint: "Click a repo to go to its terminal (or open a tab there). Pull all works on the group shown and only fast-forwards clean repos; it never merges, rebases or discards changes.",
    pullConfirm: (n) => `Pull ${n} repo${n === 1 ? "" : "s"}?`, queued: (a) => a === "pull" ? "pull queued…" : "fetch queued…",
    groups: { all: "All groups", production: "production", staging: "staging", prototype: "prototype", other: "other" },
  },
  id: {
    title: "Repositori", pullAll: "Pull semua", pulling: "Menarik…", fetching: "Mengecek remote…", addFolder: "+ Folder",
    all: "Semua", attention: "Perlu perhatian", badFile: "data/aio-repos.json tidak bisa dibaca. Perbaiki atau hapus lalu buka ulang Herdr; sebelum itu tidak ada yang disimpan.", none: "Tidak ada repo git di folder yang dipantau.",
    watched: "Folder dipantau", fromSpaces: "otomatis", remove: "hapus", hidden: (n) => `Disembunyikan (${n})`,
    show: "tampilkan", hide: "Sembunyikan dari daftar", fetched: (m) => m == null ? "belum dicek ke remote" : m < 1 ? "dicek ke remote barusan" : `dicek ke remote ${m} menit lalu`,
    summary: (c) => `${c.repos} repo · ${c.dirty} berubah · ${c.behind} tertinggal`,
    result: { updated: "diperbarui", uptodate: "sudah terbaru", skipped: "dilewati", failed: "gagal" },
    pullDone: (u, s, f) => `Pull selesai: ${u} diperbarui, ${s} dilewati, ${f} gagal`,
    commits: (n) => `${n} commit`,
    reasons: { "no upstream": "tanpa upstream", "uncommitted changes": "ada perubahan belum di-commit", "rebase/merge in progress": "sedang rebase/merge", "agent working": "ada agent bekerja di situ" },
    agentsAbove: (n) => `${n} agent sedang bekerja di folder induk repo ini. File yang sedang mereka baca bisa berubah; klik lagi untuk tetap pull.`,
    dirty: "file berubah belum di-commit", untracked: "file baru belum dilacak", ahead: "commit belum di-push", behind: "commit belum ditarik",
    noUpstream: "tanpa upstream", detached: "detached HEAD",
    hint: "Klik repo untuk pindah ke terminalnya (atau buka tab baru di sana). Pull semua berlaku untuk grup yang tampil dan hanya fast-forward repo yang bersih; tidak pernah merge, rebase, atau membuang perubahan.",
    pullConfirm: (n) => `Pull ${n} repo?`, queued: (a) => a === "pull" ? "pull menunggu antrean…" : "fetch menunggu antrean…",
    groups: { all: "Semua grup", production: "production", staging: "staging", prototype: "prototype", other: "lainnya" },
  },
};

// production / staging / prototype from the folder layout of the monorepo
const groupOf = (p) => /\/prototype(\/|$)/.test(p) ? "prototype" : /\/staging(\/|$)/.test(p) ? "staging"
  : /\/production(\/|$)/.test(p) ? "production" : "other";
const PULL_CONFIRM_MS = 6000;

const needsAttention = (r) => r.branch !== undefined && (r.dirty > 0 || r.behind > 0 || r.ahead > 0 || r.state || r.detached || !r.upstream || r.fetchError);

export default class RepoBoard extends View {
  init(_props, cx) {
    this.settings = null;       // {roots: [], hidden: [], depth}
    this.settingsText = null;   // last text read/written (writeTextFile needs it)
    this.repos = [];            // paths from scan
    this.status = {};           // path -> status
    this.fetchErr = {};         // path -> error of the last fetch
    this.pull = null;           // last pull results
    this.filter = "all";
    this.showHidden = false;
    this.showRoots = false;
    this.hover = null;
    this.group = "all";
    this.pending = null;        // "pull" | "fetch" asked for while another job ran
    this.confirmPullAt = 0;     // first click on Pull all (second click within 6 s runs it)
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        this.settingsText = await readTextFile(settingsPath());
        this.settings = this.settingsText ? JSON.parse(this.settingsText) : null;
      } catch (_e) { this.settings = null; this.broken = true; }   // never save over settings we could not read
      this.group = this.settings?.group ?? "all";
      this.filter = this.settings?.filter ?? "all";
      this.scan(cx, true);
    });
    // a short tick that only works while the Repo tab is on screen: opening it catches up within 3 s
    this.tickAt = Date.now();
    cx.timer.every(3000, (cx) => {
      if (window()?.visible === false || !onScreen(NAME)) return;
      if (Date.now() - this.tickAt < STATUS_EVERY) return;
      this.tickAt = Date.now();
      if (Date.now() - (this.scannedAt ?? 0) > SCAN_EVERY) this.scan(cx, false);
      else if (Date.now() - (this.fetchedAt ?? 0) > FETCH_EVERY) this.fetch(cx);
      else this.refresh(cx);
    });
  }

  T() { const l = shared("aio.lang") ?? "en"; return TEXT[l] ?? TEXT.en; }

  // Watched folders: the saved ones, else the folders of this machine's Herdr spaces (not home).
  roots() {
    if (this.settings?.roots?.length) return this.settings.roots;
    // Default: Herdr space folders, else where this machine's terminals are working (not home).
    const h = home(), ok = (f) => f && f !== h && f !== "~" && f !== "/";
    let dirs = spaces().filter((s) => !s.machine).map((s) => s.folder).filter(ok);
    if (dirs.length === 0) dirs = terminals().filter((x) => !String(x.address).includes(":")).map((x) => x.cwd).filter(ok);
    dirs = [...new Set(dirs)].sort((a, b) => a.length - b.length);
    return dirs.filter((d, i) => !dirs.slice(0, i).some((p) => d.startsWith(p + "/")));   // drop folders inside another one
  }
  hidden() { return this.settings?.hidden ?? []; }
  visibleRepos() { const h = new Set(this.hidden()); return this.repos.filter((p) => !h.has(p)); }
  // the repos Pull all / fetch act on: the visible ones of the group shown
  targets() { const list = this.visibleRepos(); return this.group === "all" ? list : list.filter((p) => groupOf(p) === this.group); }

  // folders of this machine's agents that are in the middle of something
  workingIn() {
    const busy = new Set(agents().filter((a) => ["working", "blocked"].includes(a.status) && !String(a.address).includes(":")).map((a) => a.address));
    return terminals().filter((x) => busy.has(x.address) && x.cwd).map((x) => x.cwd);
  }
  agentIn(path) { return this.workingIn().some((d) => d === path || d.startsWith(path + "/")); }
  // agents working above the repos to pull: which repo they use cannot be told, so you are asked instead
  agentsAbove() { const list = this.targets(); return this.workingIn().filter((d) => list.some((p) => p.startsWith(d + "/"))).length; }

  // a job ended: run what was clicked while it was going
  finish(cx) {
    this.busy = null;
    cx.notify();
    const next = this.pending;
    this.pending = null;
    if (next === "pull") this.pullAll(cx);
    else if (next === "fetch") this.fetch(cx, true);
    else if (next === "autofetch") this.fetch(cx, false);
  }

  askPull(cx) {
    if (this.busy === "pull") return;
    if (Date.now() - this.confirmPullAt < PULL_CONFIRM_MS) { this.confirmPullAt = 0; this.pullAll(cx); }
    else {
      const at = this.confirmPullAt = Date.now();
      // the button goes back to "Pull all" when the 6 s run out
      cx.timer.after(PULL_CONFIRM_MS + 50, (cx) => { if (this.confirmPullAt === at) { this.confirmPullAt = 0; cx.notify(); } });
    }
    cx.notify();
  }

  // go to a terminal already working in the repo, else open a new tab there
  openRepo(path, name) {
    const t = terminals().find((x) => x.cwd === path && x.state === "live" && !x.agent && x.where
      && !String(x.address).includes(":"));
    if (t) run("pane.focus", { terminal: t.address });
    else run("tab.new", { folder: path, name });
  }

  async save(cx, patch) {
    if (this.broken) return;   // the banner says why
    const next = { ...(this.settings ?? {}), roots: this.settings?.roots ?? [], hidden: this.hidden(), depth: this.settings?.depth ?? 5, ...patch };
    const text = JSON.stringify(next, null, 2) + "\n";
    try {
      await exec("/bin/mkdir", ["-p", `${appHome()}/data`]);
      await writeTextFile(settingsPath(), text, this.settingsText);
      this.settings = next; this.settingsText = text;
    } catch (e) {   // stale snapshot: re-read and retry once
      this.settingsText = await readTextFile(settingsPath());
      await writeTextFile(settingsPath(), text, this.settingsText);
      this.settings = next; this.settingsText = text;
    }
    cx.notify();
  }

  async sh(args, timeout) {
    const r = await exec(script(), args, { timeout });
    const d = JSON.parse(r.stdout);
    if (d.error) throw new Error(d.error);
    return d;
  }

  scan(cx, thenFetch) {
    if (this.busy) return;
    this.busy = "scan";
    cx.spawn(async (cx) => {
      try {
        const d = await this.sh(["scan", String(this.settings?.depth ?? 5), ...this.roots()], 30000);
        this.repos = d.repos; this.scannedAt = Date.now(); this.error = null;
      } catch (e) { this.error = String(e?.message ?? e); }
      this.finish(cx);
      this.refresh(cx, thenFetch && !this.fetchedAt);   // local status first (fast), then fetch
    });
  }

  refresh(cx, thenFetch) {
    const list = this.visibleRepos();
    if (this.busy || list.length === 0) return;
    this.busy = "status";
    cx.spawn(async (cx) => {
      try {
        const d = await this.sh(["status", ...list], 60000);
        this.takeStatus(d.repos);
        this.error = null;
      } catch (e) { this.error = String(e?.message ?? e); }
      if (thenFetch && !this.pending) this.pending = "autofetch";
      this.finish(cx);
    });
  }

  fetch(cx, user) {
    const list = user ? this.targets() : this.visibleRepos();
    if (list.length === 0) return;
    if (this.busy) {   // a click while another job runs: do it right after
      if (user && this.busy !== "fetch" && this.busy !== "pull" && !this.pending) { this.pending = "fetch"; cx.notify(); }
      return;
    }
    this.busy = "fetch";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const d = await this.sh(["fetch", ...list], 600000);
        this.takeStatus(d.repos);
        this.mergeFetchErr(d.fetch);
        this.fetchedAt = Date.now(); this.error = null;
      } catch (e) { this.error = String(e?.message ?? e); }
      this.finish(cx);
    });
  }

  pullAll(cx) {
    const list = this.targets();
    if (list.length === 0) return;
    if (this.busy) {
      if (this.busy !== "pull") { this.pending = "pull"; cx.notify(); }
      return;
    }
    this.busy = "pull";
    this.pull = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const used = list.filter((p) => this.agentIn(p)), rest = list.filter((p) => !used.includes(p));
        const left = used.map((path) => ({ path, result: "skipped", reason: "agent working" }));
        if (!rest.length) { this.pull = left; this.finish(cx); return; }
        const d = await this.sh(["sync", ...rest], 1500000);
        this.mergeFetchErr(d.fetch);
        this.fetchedAt = Date.now();
        this.pull = [...d.pull, ...left];
        this.takeStatus(d.repos);
        this.error = null;
      } catch (e) { this.error = String(e?.message ?? e); }
      this.finish(cx);
    });
  }

  // group and filter are kept in the settings file, so they survive a restart
  saveView(cx) {
    if (this.settings?.group === this.group && this.settings?.filter === this.filter) return;
    cx.spawn(async (cx) => { try { await this.save(cx, { group: this.group, filter: this.filter }); } catch (_e) { /* not worth an error */ } });
  }

  takeStatus(list) {   // a folder deleted since the last scan leaves the list right away
    const gone = new Set(list.filter((r) => r.missing || r.notRepo).map((r) => r.path));
    for (const r of list) { if (gone.has(r.path)) delete this.status[r.path]; else this.status[r.path] = r; }
    if (gone.size) this.repos = this.repos.filter((p) => !gone.has(p));
  }

  mergeFetchErr(list) {   // only the repos just fetched change
    for (const f of list ?? []) { if (f.ok) delete this.fetchErr[f.path]; else this.fetchErr[f.path] = f.error; }
  }

  addFolder(cx) {
    cx.spawn(async (cx) => {
      const f = await pickFolder({ prompt: "Watch" });
      if (!f) return;
      const roots = [...new Set([...(this.settings?.roots?.length ? this.settings.roots : this.roots()), f])];
      await this.save(cx, { roots });
      this.scannedAt = 0; this.scan(cx, false);
    });
  }
  removeRoot(cx, root) {
    cx.spawn(async (cx) => {
      const current = this.settings?.roots?.length ? this.settings.roots : this.roots();
      await this.save(cx, { roots: current.filter((r) => r !== root) });
      this.scan(cx, false);
    });
  }
  setHidden(cx, path, hide) {
    cx.spawn(async (cx) => {
      const h = new Set(this.hidden());
      if (hide) h.add(path); else h.delete(path);
      await this.save(cx, { hidden: [...h] });
      this.refresh(cx);
    });
  }

  label(path) {   // path relative to the watched folder it is in
    const root = this.roots().filter((r) => path === r || path.startsWith(r + "/")).sort((a, b) => b.length - a.length)[0];
    if (!root) return path.split("/").pop();
    const rel = path.slice(root.length + 1);
    return rel || root.split("/").pop();
  }

  badge(path, text, color, tip) {
    return div().id(`rb-b-${path}-${text}`).flex_none().px(5).py(1).rounded(4).text_size(10.5).font_semibold()
      .bg(theme().hover).text_color(color).tooltip(tip).child(text);
  }

  row(t, path) {
    const T = this.T(), r = this.status[path], err = this.fetchErr[path];
    const hovered = this.hover === path;
    const color = !r ? t.dim : (r.state || err || r.behind > 0) ? RED : (r.dirty > 0 || r.ahead > 0 || r.detached || !r.upstream) ? YELLOW : GREEN;
    const rel = this.label(path), cut = rel.lastIndexOf("/");
    const name = cut < 0 ? rel : rel.slice(cut + 1);
    const parent = cut < 0 ? "" : rel.slice(0, cut).replace(/^microservices\//, "").replace(/^microservices$/, "");
    const badges = [];
    if (r) {
      if (r.state) badges.push(this.badge(path, r.state, RED, r.state));
      if (r.behind > 0) badges.push(this.badge(path, `↓${r.behind}`, RED, `${r.behind} ${T.behind}`));
      if (r.ahead > 0) badges.push(this.badge(path, `↑${r.ahead}`, YELLOW, `${r.ahead} ${T.ahead}`));
      if (r.dirty > 0) badges.push(this.badge(path, `~${r.dirty}`, YELLOW, `${r.dirty} ${T.dirty}`));
      if (r.untracked > 0) badges.push(this.badge(path, `+${r.untracked}`, t.dim, `${r.untracked} ${T.untracked}`));
    }
    const branch = !r ? "…" : r.detached ? T.detached : r.branch + (r.upstream ? "" : ` · ${T.noUpstream}`);
    const branchWarn = Boolean(r?.detached || (r && !r.upstream));
    return v_flex().id(`rb-r-${path}`).gap(2).px(8).py(6).rounded(6).cursor_pointer()
      .when(hovered, (el) => el.bg(t.hover))
      .on_hover((h, cx) => { this.hover = h ? path : (this.hover === path ? null : this.hover); cx.notify(); })
      .tooltip(path)
      .on_click(() => this.openRepo(path, name))
      .child(h_flex().gap(6).items_center()
        .child(div().flex_none().size(7).rounded(4).bg(color))
        .child(div().flex_1().truncate().text_size(12).font_semibold().text_color(t.foreground).child(name))
        .children(badges)
        .when(hovered, (el) => el.child(div().id(`rb-x-${path}`).flex_none().px(3).text_size(11).text_color(t.dim)
          .hover((s) => s.text_color(t.foreground)).tooltip(T.hide)
          .on_click((_e, cx) => { cx.stop_propagation(); this.setHidden(cx, path, true); }).child("×"))))
      .child(h_flex().pl(13).gap(5).text_size(10.5).min_w(0)
        .child(div().flex_none().max_w(150).truncate().text_color(branchWarn ? YELLOW : t.muted).child(branch))
        .when(Boolean(parent), (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(parent))))
      .when(Boolean(err), (el) => el.child(div().pl(13).truncate().text_size(10).text_color(RED).tooltip(err).child(err)));
  }

  button(t, id, label, onClick, primary, tip) {
    return div().id(id).flex_none().px(8).py(3).rounded(5).text_size(11.5).cursor_pointer()
      .when(primary, (el) => el.bg(t.accent).text_color(t.accent_foreground))
      .when(!primary, (el) => el.border_1().border_color(t.border).text_color(t.muted))
      .hover((s) => s.opacity(0.85))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => onClick(cx)).child(label);
  }

  pullCard(t) {
    const T = this.T(), p = this.pull;
    if (!p) return null;
    const by = (k) => p.filter((x) => x.result === k);
    const updated = by("updated"), skipped = by("skipped"), failed = by("failed");
    const line = (x, color, text) => h_flex().gap(6).text_size(11)
      .child(div().flex_none().size(6).rounded(3).bg(color))
      .child(div().flex_1().truncate().text_color(t.foreground).child(this.label(x.path)))
      .child(div().flex_none().max_w(150).truncate().text_color(t.dim).tooltip(text).child(text));
    return v_flex().gap(5).p(10).rounded(8).bg(t.surface).border_1().border_color(failed.length ? RED : t.border)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(11.5).font_semibold().text_color(t.foreground).child(T.pullDone(updated.length, skipped.length, failed.length)))
        .child(div().id("rb-pull-x").text_size(11).text_color(t.dim).cursor_pointer().on_click((_e, cx) => { this.pull = null; cx.notify(); }).child("×")))
      .children(updated.map((x) => line(x, GREEN, T.commits(x.commits))))
      .children(failed.map((x) => line(x, RED, x.reason)))
      .children(skipped.map((x) => line(x, YELLOW, T.reasons[x.reason] ?? x.reason)));
  }

  rootsCard(t) {
    const T = this.T(), roots = this.roots(), saved = Boolean(this.settings?.roots?.length);
    return v_flex().gap(5).p(10).rounded(8).bg(t.surface).border_1().border_color(t.border)
      .child(h_flex().items_center().gap(6)
        .child(div().flex_1().min_w(0).truncate().text_size(11).font_semibold().text_color(t.muted).child(T.watched.toUpperCase()))
        .when(!saved, (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).child(T.fromSpaces)))
        .child(div().id("rb-add").flex_none().px(6).rounded(4).text_size(11).text_color(t.muted).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(T.addFolder).on_click((_e, cx) => this.addFolder(cx)).child("+")))
      .children(roots.map((r) => h_flex().gap(6).text_size(11)
        .child(div().flex_1().truncate().text_color(t.foreground).tooltip(r).child(r.replace(home(), "~")))
        .child(div().id(`rb-rm-${r}`).flex_none().text_size(10.5).text_color(t.dim).cursor_pointer()
          .hover((s) => s.text_color(RED)).on_click((_e, cx) => this.removeRoot(cx, r)).child(T.remove))))
      .when(this.hidden().length > 0, (el) => el
        .child(div().id("rb-hidden").pt(4).text_size(11).text_color(t.muted).cursor_pointer()
          .on_click((_e, cx) => { this.showHidden = !this.showHidden; cx.notify(); })
          .child(`${this.showHidden ? "▾" : "▸"} ${T.hidden(this.hidden().length)}`))
        .when(this.showHidden, (el) => el.children(this.hidden().map((p) => h_flex().gap(6).text_size(11)
          .child(div().flex_1().truncate().text_color(t.dim).tooltip(p).child(this.label(p)))
          .child(div().id(`rb-show-${p}`).flex_none().text_size(10.5).text_color(t.dim).cursor_pointer()
            .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.setHidden(cx, p, false)).child(T.show))))));
  }

  render(cx) {
    const t = theme(), T = this.T();
    const list = this.visibleRepos();
    const rows = list.map((p) => ({ ...(this.status[p] ?? { path: p }), fetchError: this.fetchErr[p] }));
    const counts = { repos: list.length, dirty: rows.filter((r) => r.dirty > 0).length, behind: rows.filter((r) => r.behind > 0).length };
    const groups = [...new Set(list.map(groupOf))];
    if (this.group !== "all" && !groups.includes(this.group)) this.group = "all";
    const inGroup = this.group === "all" ? rows : rows.filter((r) => groupOf(r.path) === this.group);
    const shown = this.filter === "attention" ? inGroup.filter(needsAttention) : inGroup;
    const confirming = Date.now() - this.confirmPullAt < PULL_CONFIRM_MS;
    const pullable = this.targets().filter((p) => { const r = this.status[p]; return !r || (r.upstream && r.dirty === 0 && !r.state); }).filter((p) => !this.agentIn(p)).length;
    const chip = (key) => div().id(`rb-g-${key}`).px(6).py(1).rounded(4).text_size(10.5).cursor_pointer()
      .when(this.group === key, (el) => el.bg(t.selected ?? t.hover).text_color(t.foreground))
      .when(this.group !== key, (el) => el.text_color(t.dim).hover((s) => s.text_color(t.foreground)))
      .on_click((_e, cx) => { this.group = key; this.confirmPullAt = 0; cx.notify(); this.saveView(cx); }).child(T.groups[key] ?? key);
    const mins = this.fetchedAt ? Math.floor((Date.now() - this.fetchedAt) / 60000) : null;
    const tab = (key, label) => div().id(`rb-f-${key}`).px(7).py(2).rounded(5).text_size(11).cursor_pointer()
      .when(this.filter === key, (el) => el.bg(t.selected ?? t.hover).text_color(t.foreground))
      .when(this.filter !== key, (el) => el.text_color(t.dim))
      .on_click((_e, cx) => { this.filter = key; cx.notify(); this.saveView(cx); }).child(label);
    const busyText = this.pending ? T.queued(this.pending) : this.busy === "pull" ? T.pulling : this.busy === "fetch" ? T.fetching : null;

    return v_flex().id("rb-board").size_full().min_h(0).bg(t.chrome).text_color(t.foreground)
      .child(h_flex().h(46).flex_none().px(14).gap(8).items_center()
        .child(div().flex_1().text_size(13).font_semibold().child(T.title))
        .child(this.busy === "pull" ? div().text_size(11.5).text_color(t.dim).child(T.pulling)
          : this.button(t, "rb-pull", confirming ? T.pullConfirm(pullable) : T.pullAll, (cx) => this.askPull(cx), true, T.hint))
        .child(div().id("rb-reload").text_size(12).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .tooltip(`git fetch · ${T.fetched(mins)}`).on_click((_e, cx) => this.fetch(cx, true)).child("↻")))
      .child(v_flex().id("rb-scroll").flex_1().min_h(0).overflow_y_scrollbar().px(10).pb(12).gap(6)
        .when(Boolean(this.broken), (el) => el.child(div().text_size(11.5).text_color(RED).child(T.badFile)))
        .when(Boolean(this.error), (el) => el.child(div().text_size(11.5).text_color(RED).child(this.error)))
        .child(h_flex().px(2).gap(4).items_center()
          .child(tab("all", T.all)).child(tab("attention", `${T.attention} (${inGroup.filter(needsAttention).length})`)))
        .when(groups.length > 1, (el) => el.child(h_flex().px(2).gap(3).items_center().flex_wrap()
          .children(["all", ...["production", "staging", "prototype", "other"].filter((g) => groups.includes(g))].map(chip))))
        .child(h_flex().px(2).gap(6).text_size(10.5).text_color(t.dim)
          .child(div().flex_1().min_w(0).truncate().child(T.summary(counts)))
          .when(Boolean(busyText), (el) => el.child(div().flex_none().text_color(YELLOW).child(busyText))))
        .when(confirming && this.agentsAbove() > 0, (el) => el.child(div().px(2).text_size(11).text_color(YELLOW).child(T.agentsAbove(this.agentsAbove()))))
        .when(Boolean(this.pull), (el) => el.child(this.pullCard(t)))
        .when(list.length === 0 && this.scannedAt, (el) => el.child(div().p(8).text_size(11.5).text_color(t.dim).child(T.none)))
        .child(v_flex().gap(1).children(shown.map((r) => this.row(t, r.path))))
        .child(div().pt(6).child(this.rootsCard(t))));
  }
}
