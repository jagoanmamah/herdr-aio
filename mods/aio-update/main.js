// AIO agent updater for Herdr: Claude Code and (when installed) Codex CLI and Antigravity CLI.
// - As a sidebar card: checks the Claude Code version every 10 minutes, shows it, posts a toast
//   when there is something to do.
// - As a dialog (click the card or toast, or the palette): lists the Claude sessions, and
//   "Update & restart all" runs updater.sh in a background herdr-core terminal (it keeps running
//   when the dialog closes). Every agent is resumed into the same session with claude --resume <id>.
// - AIO itself: once a day the backend compares the AIO repo on GitHub with the installed mods; when a
//   newer version is out the card lights up, a toast is posted once, and the dialog offers "Update AIO".

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, hc, props, closeOverlay, openOverlay, notify, theme, appHome, readTextFile, shared, setShared, checking } from "herdr";

const NAME = "aio-update";
const script = () => `${appHome()}/mods/${NAME}/updater.sh`;
const logFile = () => `${appHome()}/data/aio-update.log`;

const TEXT = {
  en: {
    checking: "checking…", checkFailed: "check failed", latest: "latest ✓",
    update: (v) => `Update ${v}`, updateShort: "Update", needRestart: (n) => `${n} need restart`,
    tooltip: "Click for agents & update",
    toastUpdateTitle: (v) => `Claude Code ${v} is available`,
    toastUpdateBody: (i) => `Installed ${i}. Click to update and resume every session.`,
    toastStaleTitle: "Agents run an old version",
    toastStaleBody: (n, who) => `${n} session(s) need a restart (${who}). Click to restart and resume.`,
    title: "Updates",
    summary: (i, l, u) => `Claude Code ${i} · latest ${l || "?"} · ${u ? "update available" : "up to date"}`,
    cxSummary: (i, l, u) => `Codex ${i} · latest ${l || "?"} · ${u ? "update available" : "up to date"}`,
    cxIn: (n) => `Codex in Herdr (${n}) — restarted automatically`,
    cxInstalls: (n) => `Codex is installed ${n} times; each one is updated:`,
    cxHow: "Codex: wait until idle → /quit → codex resume <same session>.",
    old: "old", current: "current", toastCxTitle: (v) => `Codex ${v} is available`, toastAgTitle: (v) => `Antigravity ${v} is available`,
    stUnknown: "Status unknown", agTip: "Without its statusLine AIO cannot restart it (Accounts tab: Connect)",
    inHerdr: (n) => `Agents in Herdr (${n}) — restarted automatically`,
    outside: (n) => `Outside Herdr (${n}) — restart these yourself (hover for how)`,
    how: "When updating, each agent first finishes what it is doing, then reopens in the same conversation. No work is lost.",
    running: "Running… working agents are waited for. You can close this dialog; it keeps going.",
    waitingFor: "Waiting for", restartNow: "Restart now", stop: "Stop waiting",
    restartNowTip: "Restarts it now. Its background tasks (a dev server, a long command) stop and unsent text in its input box is lost.",
    why: (st) => st === "unsent text" ? "unsent text in its input box (send or clear it)" : st === "shell" ? "background task running" : st === "busy" ? "working" : st === "waiting" ? "waiting for your answer" : st,
    done: "Done. Every agent is back in its session on the new version.",
    doneSome: (n) => `Finished, but ${n} agent(s) still run an old version (busy, unsent text or unknown session). Details below.`,
    recheck: "Check again", close: "Close",
    goUpdate: (v) => `Update to ${v}`, goRestart: (n) => `Restart ${n} agent(s)`, nothing: "Nothing to do",
    selfSummary: (i, r, u) => `AIO ${i || "?"} · latest ${r || "?"} · ${u ? "update available" : "up to date"}`,
    selfFailed: (e) => `AIO: update check failed (${e})`,
    selfToastTitle: "AIO update available",
    selfToastBody: (n) => `New version of the AIO mods (${n} mod(s) changed). Click to see what changed and update.`,
    selfGo: "Update AIO", selfUpdating: "Updating AIO…",
    selfDone: (r) => `AIO updated to ${r}. The mods reload by themselves.`,
    selfAdded: (m) => `New mod(s) ${m}: add them to your layout (see the README) to show them.`,
    selfWarn: "Your own edits in these mods are overwritten.",
    upToDate: "Up to date ✓", newAvail: (v) => `New version ${v}`, installedV: (v) => `Installed ${v}`,
    places: (n) => ` · in ${n} places`, aioName: "AIO mods", localCopy: "local copy",
    checkingDaily: "checked daily", selfOffline: "can't reach GitHub now", whatsNew: "What's new:",
    agentsTitle: (n) => `Running agents (${n})`, noAgents: "No agents running.",
    stIdle: "Ready", stBusy: "Working", stWaiting: "Needs your answer", needsRestart: "needs restart",
  },
  id: {
    checking: "cek versi…", checkFailed: "gagal cek", latest: "terbaru ✓",
    update: (v) => `Update ${v}`, updateShort: "Update", needRestart: (n) => `${n} perlu restart`,
    tooltip: "Klik untuk detail agent & update",
    toastUpdateTitle: (v) => `Claude Code ${v} tersedia`,
    toastUpdateBody: (i) => `Terpasang ${i}. Klik untuk update & lanjutkan semua sesi.`,
    toastStaleTitle: "Ada agent yang masih versi lama",
    toastStaleBody: (n, who) => `${n} sesi perlu restart (${who}). Klik untuk restart & lanjutkan sesi.`,
    title: "Update",
    summary: (i, l, u) => `Claude Code ${i} · terbaru ${l || "?"} · ${u ? "update tersedia" : "sudah terbaru"}`,
    cxSummary: (i, l, u) => `Codex ${i} · terbaru ${l || "?"} · ${u ? "update tersedia" : "sudah terbaru"}`,
    cxIn: (n) => `Codex di Herdr (${n}) — di-restart otomatis`,
    cxInstalls: (n) => `Codex terpasang ${n} kali; semuanya ikut di-update:`,
    cxHow: "Codex: tunggu idle → /quit → codex resume <sesi yang sama>.",
    old: "lama", current: "terkini", toastCxTitle: (v) => `Codex ${v} tersedia`, toastAgTitle: (v) => `Antigravity ${v} tersedia`,
    stUnknown: "Status tidak diketahui", agTip: "Tanpa statusLine, AIO tidak bisa me-restart-nya (tab Accounts: Sambungkan)",
    inHerdr: (n) => `Agent di Herdr (${n}) — di-restart otomatis`,
    outside: (n) => `Di luar Herdr (${n}) — restart sendiri (arahkan kursor untuk caranya)`,
    how: "Saat update, tiap agent menyelesaikan pekerjaannya dulu, lalu dibuka lagi di percakapan yang sama. Tidak ada pekerjaan yang hilang.",
    running: "Berjalan… agent yang sedang bekerja ditunggu sampai idle. Dialog boleh ditutup, proses tetap jalan.",
    waitingFor: "Menunggu", restartNow: "Restart sekarang", stop: "Berhenti menunggu",
    restartNowTip: "Restart sekarang juga. Tugas latar belakangnya (server dev, perintah panjang) ikut berhenti dan teks yang belum dikirim hilang.",
    why: (st) => st === "unsent text" ? "ada teks belum dikirim di kotak inputnya (kirim atau hapus)" : st === "shell" ? "ada tugas latar belakang" : st === "busy" ? "sedang bekerja" : st === "waiting" ? "menunggu jawaban Anda" : st,
    done: "Selesai. Semua agent sudah dilanjutkan dengan versi baru.",
    doneSome: (n) => `Selesai, tapi ${n} agent masih versi lama (sibuk, ada teks belum dikirim, atau sesinya tidak dikenali). Rinciannya di bawah.`,
    recheck: "Cek ulang", close: "Tutup",
    goUpdate: (v) => `Update ke ${v}`, goRestart: (n) => `Restart ${n} agent`, nothing: "Tidak ada yang perlu",
    selfSummary: (i, r, u) => `AIO ${i || "?"} · terbaru ${r || "?"} · ${u ? "update tersedia" : "sudah terbaru"}`,
    selfFailed: (e) => `AIO: gagal cek update (${e})`,
    selfToastTitle: "Update AIO tersedia",
    selfToastBody: (n) => `Versi baru mod AIO (${n} mod berubah). Klik untuk lihat perubahan & update.`,
    selfGo: "Update AIO", selfUpdating: "Meng-update AIO…",
    selfDone: (r) => `AIO sudah di-update ke ${r}. Mod dimuat ulang otomatis.`,
    selfAdded: (m) => `Mod baru ${m}: tambahkan ke layout Anda (lihat README) supaya tampil.`,
    selfWarn: "Editan Anda sendiri di mod ini akan ditimpa.",
    upToDate: "Sudah terbaru ✓", newAvail: (v) => `Versi baru ${v}`, installedV: (v) => `Terpasang ${v}`,
    places: (n) => ` · di ${n} lokasi`, aioName: "Mod AIO", localCopy: "salinan lokal",
    checkingDaily: "dicek tiap hari", selfOffline: "GitHub tidak terjangkau", whatsNew: "Yang baru:",
    agentsTitle: (n) => `Agent yang berjalan (${n})`, noAgents: "Tidak ada agent yang berjalan.",
    stIdle: "Siap", stBusy: "Sedang bekerja", stWaiting: "Menunggu jawaban Anda", needsRestart: "perlu restart",
  },
};

function verLt(a, b) {
  if (!a || !b) return false;
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  }
  return false;
}

function analyse(s) {
  if (!s) return null;
  const needUpdate = verLt(s.installed, s.latest);
  const target = needUpdate ? s.latest : s.installed;
  const stale = s.herdr.filter((a) => verLt(a.version, target));
  const cx = s.codex ?? null;
  const cxUpdate = Boolean(cx && verLt(cx.installed, cx.latest));
  const known = (a) => a.sessionId;   // without its session an agent cannot be resumed, so it is not offered
  const cxStale = cx ? cx.herdr.filter((a) => a.outdated && known(a)) : [];
  // after a Codex update every running Codex is older than the new binary
  const cxRestart = cxUpdate ? cx.herdr.filter(known) : cxStale;
  const ag = s.agy ?? null;
  const agUpdate = Boolean(ag && verLt(ag.installed, ag.latest));
  const agStale = ag ? ag.herdr.filter((a) => a.sessionId && (agUpdate || a.outdated)) : [];
  const anyUpdate = needUpdate || cxUpdate || agUpdate;
  const restarts = (needUpdate ? s.herdr.filter((a) => verLt(a.version, s.latest)) : stale).length + cxRestart.length + agStale.length;
  // every agent on an old version, also those AIO cannot restart
  const old = stale.length + [...(cx?.herdr ?? []), ...(ag?.herdr ?? [])].filter((a) => a.outdated).length;
  return { old, needUpdate, target, stale, cx, cxUpdate, cxStale, ag, agUpdate, agStale, anyUpdate, restarts, action: anyUpdate || restarts > 0 };
}

// agents the running update still waits for: "[tN] waiting: agent is X" with no later line saying it was handled
function waitingFromLog(log) {
  const state = {};
  for (const line of (log ?? "").split("\n")) {
    const m = line.match(/\[(t\d+)\] (.*)$/);
    if (!m) continue;
    const w = m[2].match(/^waiting: agent is (.+?) \(/);
    if (w) state[m[1]] = w[1];
    else if (/^(OK:|reopened|already exited|restart now|codex already exited)/.test(m[2])) delete state[m[1]];
  }
  return Object.entries(state).map(([terminal, st]) => ({ terminal, state: st }));
}

async function loadStatus() {
  const r = await exec(script(), ["status"], { timeout: 30000 });
  if (r.code !== 0) throw new Error(r.stderr || "status failed");
  const s = JSON.parse(r.stdout);
  if (s.error) throw new Error(s.error);
  return s;
}

// AIO itself: the backend checks GitHub at most once a day (--force: now)
async function loadSelf(force) {
  const r = await exec(script(), force ? ["self-status", "--force"] : ["self-status"], { timeout: 90000 });
  if (r.code !== 0) throw new Error(r.stderr || "self-status failed");
  return JSON.parse(r.stdout);
}
const short = (sha) => (sha ? sha.slice(0, 7) : "");

export default class ClaudeUpdate extends View {
  init(_props, cx) {
    this.status = null;
    this.error = null;
    this.running = false;
    this.done = false;
    this.log = "";
    this.self = null;
    this.selfBusy = false;
    if (checking()) return;
    this.refresh(cx);
    if (this.isDialog()) cx.timer.every(3000, (cx) => this.tick(cx));
    else {
      cx.timer.every(10 * 60 * 1000, (cx) => this.refresh(cx));
      // the dialog is another copy of this mod: when it learns something new, the card re-checks right away
      this.seen = shared("aio.statusAt") ?? null;
      cx.timer.every(3000, (cx) => {
        const at = shared("aio.statusAt") ?? null;
        if (at !== this.seen) { this.seen = at; this.refresh(cx); }
      });
    }
  }

  isDialog() { return Boolean(props()?.overlay); }

  lang() {
    const l = shared("aio.lang") ?? this.status?.systemLang ?? "en";
    return TEXT[l] ? l : "en";
  }
  T() { return TEXT[this.lang()]; }

  refresh(cx, force = false) {
    this.refreshSelf(cx, force);
    cx.spawn(async (cx) => {
      try {
        this.status = await loadStatus();
        this.error = null;
        if (this.isDialog()) setShared("aio.statusAt", Date.now());
        // a run already going (started earlier, dialog reopened): follow it instead of offering the button again
        if (this.isDialog() && this.status.running && !this.done) this.running = true;
        if (!this.isDialog()) this.maybeNotify();
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  refreshSelf(cx, force) {
    cx.spawn(async (cx) => {
      try {
        this.self = await loadSelf(force);
        if (!this.isDialog()) this.maybeNotifySelf();
      } catch (e) {
        this.self = { ...(this.self ?? {}), error: String(e?.message ?? e) };
      }
      cx.notify();
    });
  }

  maybeNotifySelf() {
    const s = this.self, T = this.T();
    if (!s?.available || shared("aio.selfNotified") === s.remote) return;
    setShared("aio.selfNotified", s.remote);
    notify({
      title: T.selfToastTitle,
      body: T.selfToastBody(s.changed?.length ?? 0),
      level: "info",
      action: { name: "mod.open", args: { name: NAME } },
    });
  }

  // copies the new mods into Herdr; Herdr reloads them (this dialog too, so the result is kept in shared)
  selfUpdate(cx) {
    this.selfBusy = true;
    cx.spawn(async (cx) => {
      const r = await exec(script(), ["self-update"], { timeout: 120000 });
      this.selfBusy = false;
      try {
        const out = JSON.parse(r.stdout);
        if (out.error) throw new Error(out.error);
        this.self = out;
        setShared("aio.selfDone", { remote: out.remote, added: out.added ?? [] });
        setShared("aio.statusAt", Date.now());
      } catch (e) {
        this.self = { ...(this.self ?? {}), error: String(e?.message ?? e) || r.stderr };
      }
      cx.notify();
    });
    cx.notify();
  }

  maybeNotify() {
    const s = this.status, a = analyse(s), T = this.T();
    if (!a?.action) return;
    const key = `${s.installed}>${a.target}:${a.stale.length}|${a.cx?.installed}>${a.cx?.latest}:${a.cxStale.length}`
      + (a.ag ? `|${a.ag.installed}>${a.ag.latest}:${a.agStale.length}` : "");
    if (shared("aio.notified") === key) return;
    setShared("aio.notified", key);
    notify({
      title: a.needUpdate ? T.toastUpdateTitle(s.latest) : a.cxUpdate ? T.toastCxTitle(a.cx.latest) : a.agUpdate ? T.toastAgTitle(a.ag.latest) : T.toastStaleTitle,
      body: a.needUpdate ? T.toastUpdateBody(s.installed) : a.cxUpdate ? T.toastUpdateBody(a.cx.installed) : a.agUpdate ? T.toastUpdateBody(a.ag.installed) : T.toastStaleBody(a.restarts,
        [a.stale.length && "Claude", a.cxStale.length && "Codex", a.agStale.length && "Antigravity"].filter(Boolean).join(", ")),
      level: "info",
      action: { name: "mod.open", args: { name: NAME } },
    });
  }

  tick(cx) {
    if (!this.running) return;
    cx.spawn(async (cx) => {
      this.log = (await readTextFile(logFile())) ?? "";
      if (/=== done ===/.test(this.log)) {
        this.running = false;
        this.done = true;
        this.status = await loadStatus().catch(() => this.status);
        setShared("aio.notified", null);
        setShared("aio.statusAt", Date.now());
      }
      cx.notify();
    });
  }

  start(cx) {
    const a = analyse(this.status);
    this.running = true;
    this.done = false;
    this.log = "…";
    cx.spawn(async (cx) => {
      const args = ["run", "--bg", "--rm", "--no-parent", "--", script(), "run"];
      if (!a?.anyUpdate) args.push("--no-update");
      const r = await hc(args);
      if (r.code !== 0) { this.running = false; this.error = r.stderr || r.stdout; }
      cx.notify();
    });
    cx.notify();
  }

  // one agent now, without waiting for idle (stops its background tasks); logs into the same file
  restartNow(cx, terminal) {
    cx.spawn(async (cx) => {
      await hc(["run", "--bg", "--rm", "--no-parent", "--", script(), "restart", terminal, "--force"]);
      cx.notify();
    });
  }

  stopRun(cx) {
    cx.spawn(async (cx) => {
      await exec(script(), ["stop"], { timeout: 15000 });
      this.log = (await readTextFile(logFile())) ?? "";
      this.running = false; this.done = true;
      cx.notify();
    });
  }

  // ---------- sidebar card ----------
  renderCard(t) {
    const s = this.status, a = analyse(s), T = this.T();
    let dot = t.idle, title = "Claude Code", badge = T.checking, hot = false;
    if (this.error) { dot = t.blocked; badge = T.checkFailed; }
    const name = !s ? "Agents" : !a.cx && !a.ag ? `Claude Code ${s.installed}`
      : [`Claude ${s.installed}`, a.cx && `Codex ${a.cx.installed}`, a.ag && `Agy ${a.ag.installed || "?"}`].filter(Boolean).join(" · ");
    if (s) title = name;
    if (this.error) { /* keep */ }
    // update: the version change in the title, a short pill (the sidebar is narrow)
    else if (s && a.needUpdate) { dot = t.accent; title = `Claude ${s.installed} → ${s.latest}`; badge = T.updateShort; hot = true; }
    else if (s && a.cxUpdate) { dot = t.accent; title = `Codex ${a.cx.installed} → ${a.cx.latest}`; badge = T.updateShort; hot = true; }
    else if (s && a.agUpdate) { dot = t.accent; title = `Antigravity ${a.ag.installed} → ${a.ag.latest}`; badge = T.updateShort; hot = true; }
    else if (s && a.restarts) { dot = t.working; badge = T.needRestart(a.restarts); hot = true; }
    else if (this.self?.available) { dot = t.accent; title = `AIO ${short(this.self.installed) || "?"} → ${short(this.self.remote)}`; badge = T.updateShort; hot = true; }
    else if (s) { dot = t.done; badge = a.cx || a.ag ? "✓" : T.latest; }

    const pill = div().flex_none().px(7).py(1).rounded(5).text_size(10.5)
      .bg(hot ? t.solid : t.raised).text_color(hot ? t.solid_foreground : t.muted)
      .when(hot, (el) => el.font_semibold())
      .child(badge);

    return h_flex().id("cu-wrap").size_full().px(10).items_center().child(
      h_flex().id("cu-card").w_full().h(28).px(10).gap(8).items_center().rounded(7)
        .border_1().border_color(hot ? t.accent : t.border).bg(hot ? t.selected : t.surface)
        .cursor_pointer().hover((st) => st.bg(t.hover))
        .tooltip(this.error ?? (s ? `${title}\n${T.tooltip}` : T.tooltip))
        .on_click(() => openOverlay({ mod: NAME, kind: "dialog", width: 620, height: 600 }))
        .child(div().flex_none().size(7).rounded(4).bg(dot))
        .child(div().flex_1().truncate().text_size(12).text_color(t.foreground).child(title))
        .child(pill));
  }

  // ---------- dialog ----------
  renderDialog(t) {
    const s = this.status, a = analyse(s), T = this.T();
    const btn = (id, label, primary, onClick, enabled = true) =>
      h_flex().id(id).h(32).px(14).items_center().rounded(8).border_1()
        .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
        .text_color(primary ? t.solid_foreground : t.foreground)
        .when(!enabled, (el) => el.opacity(0.4))
        .when(enabled, (el) => el.cursor_pointer().hover((st) => st.opacity(0.88)).on_click(onClick))
        .child(label);
    const langBtn = (code) =>
      div().id(`cu-lang-${code}`).px(6).py(1).rounded(4).text_size(11).cursor_pointer()
        .bg(this.lang() === code ? t.raised : t.popover)
        .text_color(this.lang() === code ? t.foreground : t.dim)
        .on_click(() => setShared("aio.lang", code))
        .child(code.toUpperCase());

    const head = h_flex().flex_none().items_center()
      .child(div().flex_1().text_size(16).font_semibold().text_color(t.foreground).child(T.title))
      .child(h_flex().gap(2).child(langBtn("en")).child(langBtn("id")));

    let body;
    if (this.running || this.done) {
      const lines = this.log.trim().split("\n").slice(-16).join("\n");
      const waits = this.running ? waitingFromLog(this.log) : [];
      body = v_flex().flex_1().min_h(0).gap(6)
        .child(div().text_size(12).text_color(this.done && !a?.old ? t.done : t.working)
          .child(!this.done ? T.running : a?.old ? T.doneSome(a.old) : T.done))
        .children(waits.map((w) => h_flex().gap(10).items_center().text_size(12)
          .child(div().w(70).text_color(t.dim).child(w.terminal))
          .child(div().flex_1().truncate().text_color(t.foreground).child(`${T.waitingFor}: ${T.why(w.state)}`))
          .child(h_flex().id(`cu-now-${w.terminal}`).h(26).px(10).items_center().rounded(6).border_1().border_color(t.input)
            .bg(t.raised).text_color(t.foreground).cursor_pointer().hover((st) => st.opacity(0.88))
            .tooltip(T.restartNowTip)
            .on_click((_e, cx) => this.restartNow(cx, w.terminal)).child(T.restartNow))))
        .child(div().id("cu-log").flex_1().min_h(0).overflow_y_scrollbar().p(8).rounded(6).bg(t.background)
          .font_family("Menlo").text_size(11).text_color(t.muted).child(lines));
    } else {
      body = v_flex().id("cu-list").flex_1().min_h(0).overflow_y_scrollbar().gap(14)
        .child(this.renderProducts(t, T, s, a))
        .when(Boolean(s), (el) => el.child(this.renderAgents(t, T, s, a)))
        .child(div().text_size(11).text_color(t.dim).child(T.how));
    }

    const label = !a?.action ? "" : a.needUpdate ? T.goUpdate(`Claude Code ${s.latest}`) : a.cxUpdate ? T.goUpdate(`Codex ${a.cx.latest}`) : a.agUpdate ? T.goUpdate(`Antigravity ${a.ag.latest}`) : T.goRestart(a.restarts);
    return v_flex().id("cu-dialog").size_full().min_h(0).p(18).gap(14).rounded(8).bg(t.popover).text_size(13)
      .child(head)
      .child(body)
      .child(h_flex().flex_none().justify_end().gap(8).text_size(12)
        .child(btn("cu-refresh", T.recheck, false, (_e, cx) => this.refresh(cx, true), !this.running))
        .when(this.running, (el) => el.child(btn("cu-stop", T.stop, false, (_e, cx) => this.stopRun(cx))))
        .child(btn("cu-close", T.close, false, () => closeOverlay(props().overlay)))
        .when(!this.running && !this.done && Boolean(a?.action), (el) =>
          el.child(btn("cu-go", label, true, (_e, cx) => this.start(cx)))));
  }

  // one card per thing AIO keeps up to date: name + installed version on the left, a plain status on the right
  productRow(t, id, name, sub, status, tone, action) {
    const color = tone === "new" ? t.accent : tone === "bad" ? t.blocked : tone === "ok" ? t.done : t.muted;
    return h_flex().id(id).w_full().px(12).py(8).gap(10).items_center().rounded(8).border_1()
      .border_color(tone === "new" ? t.accent : t.border).bg(tone === "new" ? t.selected : t.surface)
      .child(div().flex_none().size(8).rounded(4).bg(color))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(13).font_semibold().text_color(t.foreground).child(name))
        .child(div().text_size(11).truncate().text_color(t.dim).child(sub)))
      .child(div().flex_none().text_size(12).text_color(color).when(tone === "new", (el) => el.font_semibold()).child(status))
      .when(Boolean(action), (el) => el.child(action));
  }

  renderProducts(t, T, s, a) {
    const rows = v_flex().gap(6);
    if (!s && !this.error) return rows.child(div().text_size(12).text_color(t.muted).child(T.checking));
    if (this.error) rows.child(this.productRow(t, "cu-p-claude", "Claude Code", this.error, T.checkFailed, "bad"));
    else rows.child(this.productRow(t, "cu-p-claude", "Claude Code", T.installedV(s.installed),
      a.needUpdate ? T.newAvail(s.latest) : T.upToDate, a.needUpdate ? "new" : "ok"));
    if (a?.cx) {
      const n = (a.cx.installs ?? []).length;
      rows.child(this.productRow(t, "cu-p-codex", "Codex", T.installedV(a.cx.installed) + (n > 1 ? T.places(n) : ""),
        a.cxUpdate ? T.newAvail(a.cx.latest) : T.upToDate, a.cxUpdate ? "new" : "ok")
        .when(n > 1, (el) => el.tooltip(a.cx.installs.map((x) => `${x.path}  ${x.version}`).join("\n"))));
    }
    if (a?.ag) rows.child(this.productRow(t, "cu-p-agy", "Antigravity", T.installedV(a.ag.installed || "?"),
      a.agUpdate ? T.newAvail(a.ag.latest) : a.ag.installed && a.ag.latest ? T.upToDate : T.checkFailed,
      a.agUpdate ? "new" : a.ag.installed && a.ag.latest ? "ok" : "bad"));
    return rows.child(this.renderSelf(t, T));
  }

  renderAgents(t, T, s, a) {
    const stLabel = (st) => ({ idle: T.stIdle, busy: T.stBusy, waiting: T.stWaiting, done: T.stIdle, working: T.stBusy, unknown: T.stUnknown }[st] ?? st);
    const stColor = (st) => (st === "busy" || st === "working" ? t.working : st === "waiting" ? t.blocked : t.idle);
    const row = (id, name, st, old, tip) => h_flex().id(id).gap(10).items_center().px(4).py(3).text_size(12).tooltip(tip)
      .child(div().flex_none().size(6).rounded(3).bg(stColor(st)))
      .child(div().flex_1().truncate().text_color(t.foreground).child(name))
      .when(old, (el) => el.child(div().flex_none().px(6).rounded(4).text_size(10.5).bg(t.raised).text_color(t.blocked).child(T.needsRestart)))
      .child(div().flex_none().w(110).text_color(stColor(st)).child(stLabel(st)));
    const claude = s.herdr.map((x) => row(`cu-a-${x.terminal}`, x.name ?? "Claude", x.status, verLt(x.version, a.target),
      `${x.terminal} · Claude ${x.version}`));
    const codex = (a.cx?.herdr ?? []).map((x) => row(`cu-x-${x.terminal}`, "Codex", x.status,
      a.cxUpdate || x.outdated, `${x.terminal} · Codex`));
    const agy = (a.ag?.herdr ?? []).map((x) => row(`cu-g-${x.terminal}`, x.name || "Antigravity", x.status,
      a.agStale.includes(x), `${x.terminal} · Antigravity ${x.version ?? ""}${x.sessionId ? "" : `\n${T.agTip}`}`));
    const all = [...claude, ...codex, ...agy];
    return v_flex().gap(4)
      .child(div().text_size(12).font_semibold().text_color(t.foreground).child(T.agentsTitle(all.length)))
      .when(all.length === 0, (el) => el.child(div().pl(4).text_size(12).text_color(t.dim).child(T.noAgents)))
      .children(all)
      .when(s.outside.length > 0, (el) => el
        .child(div().pt(8).text_size(12).font_semibold().text_color(t.foreground).child(T.outside(s.outside.length)))
        .children(s.outside.map((x) => row(`cu-o-${x.pid}`, x.name ?? x.sessionId, x.status, verLt(x.version, a.target),
          `pid ${x.pid} · Claude ${x.version}\n/exit, then claude --resume ${x.sessionId}`))));
  }

  // ---------- AIO itself (in the dialog) ----------
  renderSelf(t, T) {
    const s = this.self;
    const done = shared("aio.selfDone");
    const justDone = done && s && done.remote === s.installed && !s.available;
    const ver = s?.installed ? short(s.installed) : T.localCopy;
    let row;
    if (!s) row = this.productRow(t, "cu-p-aio", T.aioName, T.checkingDaily, T.checking, "");
    else if (s.error && !s.remote) row = this.productRow(t, "cu-p-aio", T.aioName, s.error, T.checkFailed, "bad");
    else {
      const go = s.available ? h_flex().id("cu-self-go").h(26).px(10).items_center().rounded(6).text_size(11)
        .bg(t.solid).text_color(t.solid_foreground).tooltip(T.selfWarn)
        .when(this.selfBusy, (b) => b.opacity(0.5))
        .when(!this.selfBusy, (b) => b.cursor_pointer().hover((st) => st.opacity(0.88)).on_click((_e, cx) => this.selfUpdate(cx)))
        .child(this.selfBusy ? T.selfUpdating : T.selfGo) : null;
      row = this.productRow(t, "cu-p-aio", T.aioName, `${T.installedV(ver)} · ${s.error ? T.selfOffline : T.checkingDaily}`,
        s.available ? T.newAvail(short(s.remote)) : T.upToDate, s.available ? "new" : "ok", go);
    }
    return v_flex().gap(3).child(row)
      .when(Boolean(s?.available) && (s.commits ?? []).length > 0, (el) => el
        .child(div().pl(12).pt(2).text_size(11).text_color(t.muted).child(T.whatsNew))
        .children(s.commits.map((c, i) => div().id(`cu-self-c-${i}`).pl(12).text_size(11).truncate().text_color(t.dim)
          .child(`• ${c.replace(/^[0-9a-f]{7,} /, "")}`))))
      .when(Boolean(justDone), (el) => el
        .child(div().pl(12).text_size(11).text_color(t.done).child(T.selfDone(short(done.remote))))
        .when((done.added ?? []).length > 0, (e2) => e2.child(div().pl(12).text_size(11).text_color(t.working).child(T.selfAdded(done.added.join(", "))))));
  }

  render(cx) {
    const t = theme();
    return this.isDialog() ? this.renderDialog(t) : this.renderCard(t);
  }
}
