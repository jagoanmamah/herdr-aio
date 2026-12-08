// AIO agent updater for Herdr: Claude Code and (when installed) Codex CLI.
// - As a sidebar card: checks the Claude Code version every 10 minutes, shows it, posts a toast
//   when there is something to do.
// - As a dialog (click the card or toast, or the palette): lists the Claude sessions, and
//   "Update & restart all" runs updater.sh in a background herdr-core terminal (it keeps running
//   when the dialog closes). Every agent is resumed into the same session with claude --resume <id>.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, hc, props, closeOverlay, openOverlay, notify, theme, appHome, readTextFile, shared, setShared, checking, focused } from "herdr";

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
    toastStaleTitle: "Claude agents run an old version",
    toastStaleBody: (n, v) => `${n} session(s) need a restart to ${v}. Click to restart and resume.`,
    title: "Update agents",
    summary: (i, l, u) => `Claude Code ${i} · latest ${l || "?"} · ${u ? "update available" : "up to date"}`,
    cxSummary: (i, l, u) => `Codex ${i} · latest ${l || "?"} · ${u ? "update available" : "up to date"}`,
    cxIn: (n) => `Codex in Herdr (${n}) — restarted automatically`,
    cxHow: "Codex: wait until idle → /quit → codex resume <same session>.",
    old: "old", current: "current", toastCxTitle: (v) => `Codex ${v} is available`,
    inHerdr: (n) => `Agents in Herdr (${n}) — restarted automatically`,
    outside: (n) => `Outside Herdr (${n}) — restart by hand: /exit, then claude --resume <id>`,
    how: "Each agent: wait until idle → /exit → claude --resume <same session>, keeping its flags. Working agents are never interrupted.",
    running: "Running… working agents are waited for. You can close this dialog; it keeps going.",
    waitingFor: "Waiting for", restartNow: "Restart now", stop: "Stop waiting",
    restartNowTip: "Restarts it now. Its background tasks (a dev server, a long command) stop.",
    why: (st) => st === "shell" ? "background task running" : st === "busy" ? "working" : st === "waiting" ? "waiting for your answer" : st,
    done: "Done. Every agent is back in its session on the new version.",
    recheck: "Check again", close: "Close",
    goUpdate: (v) => `Update to ${v} & restart all`, goRestart: (n) => `Restart ${n} agent(s)`, nothing: "Nothing to do",
  },
  id: {
    checking: "cek versi…", checkFailed: "gagal cek", latest: "terbaru ✓",
    update: (v) => `Update ${v}`, updateShort: "Update", needRestart: (n) => `${n} perlu restart`,
    tooltip: "Klik untuk detail agent & update",
    toastUpdateTitle: (v) => `Claude Code ${v} tersedia`,
    toastUpdateBody: (i) => `Terpasang ${i}. Klik untuk update & lanjutkan semua sesi.`,
    toastStaleTitle: "Agent Claude masih versi lama",
    toastStaleBody: (n, v) => `${n} sesi perlu restart ke ${v}. Klik untuk restart & lanjutkan sesi.`,
    title: "Update agent",
    summary: (i, l, u) => `Claude Code ${i} · terbaru ${l || "?"} · ${u ? "update tersedia" : "sudah terbaru"}`,
    cxSummary: (i, l, u) => `Codex ${i} · terbaru ${l || "?"} · ${u ? "update tersedia" : "sudah terbaru"}`,
    cxIn: (n) => `Codex di Herdr (${n}) — di-restart otomatis`,
    cxHow: "Codex: tunggu idle → /quit → codex resume <sesi yang sama>.",
    old: "lama", current: "terkini", toastCxTitle: (v) => `Codex ${v} tersedia`,
    inHerdr: (n) => `Agent di Herdr (${n}) — di-restart otomatis`,
    outside: (n) => `Di luar Herdr (${n}) — restart manual: /exit lalu claude --resume <id>`,
    how: "Tiap agent: tunggu idle → /exit → claude --resume <sesi yang sama>, flag-nya tetap. Agent yang sedang bekerja tidak diganggu.",
    running: "Berjalan… agent yang sedang bekerja ditunggu sampai idle. Dialog boleh ditutup, proses tetap jalan.",
    waitingFor: "Menunggu", restartNow: "Restart sekarang", stop: "Berhenti menunggu",
    restartNowTip: "Restart sekarang juga. Tugas latar belakangnya (server dev, perintah panjang) ikut berhenti.",
    why: (st) => st === "shell" ? "ada tugas latar belakang" : st === "busy" ? "sedang bekerja" : st === "waiting" ? "menunggu jawaban Anda" : st,
    done: "Selesai. Semua agent sudah dilanjutkan dengan versi baru.",
    recheck: "Cek ulang", close: "Tutup",
    goUpdate: (v) => `Update ke ${v} & restart semua`, goRestart: (n) => `Restart ${n} agent`, nothing: "Tidak ada yang perlu",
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
  const cxStale = cx ? cx.herdr.filter((a) => a.outdated) : [];
  // after a Codex update every running Codex is older than the new binary
  const cxRestart = cxUpdate ? (cx?.herdr ?? []) : cxStale;
  const anyUpdate = needUpdate || cxUpdate;
  const restarts = (needUpdate ? s.herdr.filter((a) => verLt(a.version, s.latest)) : stale).length + cxRestart.length;
  return { needUpdate, target, stale, cx, cxUpdate, cxStale, anyUpdate, restarts, action: anyUpdate || restarts > 0 };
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

// ---- clipboard history for aio-clipboard (kept in shared "aio.clip", which Herdr persists). Herdr stops panel
// tabs that aren't shown, so this always-visible card watches the clipboard; aio-clipboard does it too.
const CLIP_MAX = 100, CLIP_LEN = 20000;
function clipAdd(items, text) {
  const old = items.find((x) => x.text === text);
  let next = [{ text, at: Date.now(), pinned: old?.pinned ?? false }, ...items.filter((x) => x.text !== text)];
  const extra = next.filter((x) => !x.pinned).slice(CLIP_MAX);
  if (extra.length) { const drop = new Set(extra); next = next.filter((x) => !drop.has(x)); }
  return next;
}
function clipWatch(cx) {
  const f = focused();
  if (f?.terminal && f.terminal !== shared("aio.clip.term")) setShared("aio.clip.term", f.terminal);
  const text = cx.read_from_clipboard();
  if (!text || text === shared("aio.clip.last")) return;
  setShared("aio.clip.last", text);
  const st = shared("aio.clip") ?? { items: [], paused: false };
  if (st.paused || !text.trim() || text.length > CLIP_LEN) return;
  setShared("aio.clip", { ...st, items: clipAdd(st.items ?? [], text) });
}

export default class ClaudeUpdate extends View {
  init(_props, cx) {
    this.status = null;
    this.error = null;
    this.running = false;
    this.done = false;
    this.log = "";
    if (checking()) return;
    this.refresh(cx);
    if (this.isDialog()) cx.timer.every(3000, (cx) => this.tick(cx));
    else {
      cx.timer.every(10 * 60 * 1000, (cx) => this.refresh(cx));
      // the dialog is another copy of this mod: when it learns something new, the card re-checks right away
      this.seen = shared("aio.statusAt") ?? null;
      cx.timer.every(1000, (cx) => clipWatch(cx));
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

  refresh(cx) {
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

  maybeNotify() {
    const s = this.status, a = analyse(s), T = this.T();
    if (!a?.action) return;
    const key = `${s.installed}>${a.target}:${a.stale.length}|${a.cx?.installed}>${a.cx?.latest}:${a.cxStale.length}`;
    if (shared("aio.notified") === key) return;
    setShared("aio.notified", key);
    notify({
      title: a.needUpdate ? T.toastUpdateTitle(s.latest) : a.cxUpdate ? T.toastCxTitle(a.cx.latest) : T.toastStaleTitle,
      body: a.needUpdate ? T.toastUpdateBody(s.installed) : a.cxUpdate ? T.toastUpdateBody(a.cx.installed) : T.toastStaleBody(a.restarts, a.target),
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
    this.forced = { ...(this.forced ?? {}), [terminal]: true };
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
    const name = s ? (a.cx ? `Claude ${s.installed} · Codex ${a.cx.installed}` : `Claude Code ${s.installed}`) : "Agents";
    if (s) title = name;
    if (this.error) { /* keep */ }
    // update: the version change in the title, a short pill (the sidebar is narrow)
    else if (s && a.needUpdate) { dot = t.accent; title = `Claude ${s.installed} → ${s.latest}`; badge = T.updateShort; hot = true; }
    else if (s && a.cxUpdate) { dot = t.accent; title = `Codex ${a.cx.installed} → ${a.cx.latest}`; badge = T.updateShort; hot = true; }
    else if (s && a.restarts) { dot = t.working; badge = T.needRestart(a.restarts); hot = true; }
    else if (s) { dot = t.done; badge = a.cx ? "✓" : T.latest; }

    const pill = div().flex_none().px(7).py(1).rounded(5).text_size(10.5)
      .bg(hot ? t.solid : t.raised).text_color(hot ? t.solid_foreground : t.muted)
      .when(hot, (el) => el.font_semibold())
      .child(badge);

    return h_flex().id("cu-wrap").size_full().px(10).items_center().child(
      h_flex().id("cu-card").w_full().h(28).px(10).gap(8).items_center().rounded(7)
        .border_1().border_color(hot ? t.accent : t.border).bg(hot ? t.selected : t.surface)
        .cursor_pointer().hover((st) => st.bg(t.hover))
        .tooltip(this.error ?? (s ? `${title}\n${T.tooltip}` : T.tooltip))
        .on_click(() => openOverlay({ mod: NAME, kind: "dialog", width: 620, height: 500 }))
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

    const head = v_flex().gap(4)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child(T.title))
        .child(h_flex().gap(2).child(langBtn("en")).child(langBtn("id"))))
      .child(div().text_size(12).text_color(this.error ? t.blocked : t.muted).child(
        this.error ?? (!s ? T.checking : T.summary(s.installed, s.latest, a.needUpdate))))
      .when(Boolean(a?.cx), (el) => el.child(div().text_size(12).text_color(t.muted)
        .child(T.cxSummary(a.cx.installed, a.cx.latest, a.cxUpdate))));

    let body;
    if (this.running || this.done) {
      const lines = this.log.trim().split("\n").slice(-16).join("\n");
      const waits = this.running ? waitingFromLog(this.log) : [];
      body = v_flex().flex_1().min_h(0).gap(6)
        .child(div().text_size(12).text_color(this.done ? t.done : t.working).child(this.done ? T.done : T.running))
        .children(waits.map((w) => h_flex().gap(10).items_center().text_size(12)
          .child(div().w(70).text_color(t.dim).child(w.terminal))
          .child(div().flex_1().truncate().text_color(t.foreground).child(`${T.waitingFor}: ${T.why(w.state)}`))
          .child(h_flex().id(`cu-now-${w.terminal}`).h(26).px(10).items_center().rounded(6).border_1().border_color(t.input)
            .bg(t.raised).text_color(t.foreground).cursor_pointer().hover((st) => st.opacity(0.88))
            .tooltip(T.restartNowTip)
            .on_click((_e, cx) => this.restartNow(cx, w.terminal)).child(T.restartNow))))
        .child(div().id("cu-log").flex_1().min_h(0).overflow_y_scrollbar().p(8).rounded(6).bg(t.background)
          .font_family("Menlo").text_size(11).text_color(t.muted).child(lines));
    } else if (s) {
      const row = (x, outside) => {
        const old = verLt(x.version, a.target);
        return h_flex().gap(10).text_size(12)
          .child(div().w(70).text_color(t.dim).child(outside ? `pid ${x.pid}` : x.terminal))
          .child(div().flex_1().truncate().text_color(t.foreground).child(x.name ?? x.sessionId))
          .child(div().w(70).text_color(x.status === "idle" ? t.idle : t.working).child(x.status))
          .child(div().w(80).text_color(old ? t.blocked : t.done).child(`${x.version}${old ? " ↻" : ""}`));
      };
      body = v_flex().id("cu-list").flex_1().min_h(0).overflow_y_scrollbar().gap(6)
        .child(div().text_size(12).font_semibold().text_color(t.foreground).child(T.inHerdr(s.herdr.length)))
        .children(s.herdr.map((x) => row(x, false)))
        .when(s.outside.length > 0, (el) => el
          .child(div().pt(8).text_size(12).font_semibold().text_color(t.foreground).child(T.outside(s.outside.length)))
          .children(s.outside.map((x) => row(x, true))))
        .when(Boolean(a.cx), (el) => el
          .child(div().pt(8).text_size(12).font_semibold().text_color(t.foreground).child(T.cxIn(a.cx.herdr.length)))
          .children(a.cx.herdr.map((x) => {
            const old = a.cxUpdate || x.outdated;
            return h_flex().gap(10).text_size(12)
              .child(div().w(70).text_color(t.dim).child(x.terminal))
              .child(div().flex_1().truncate().text_color(t.foreground).child(x.sessionId ?? "codex"))
              .child(div().w(70).text_color(x.status === "idle" ? t.idle : t.working).child(x.status))
              .child(div().w(80).text_color(old ? t.blocked : t.done).child(old ? `${T.old} ↻` : T.current));
          })))
        .child(div().pt(8).text_size(11).text_color(t.dim).child(T.how))
        .when(Boolean(a.cx), (el) => el.child(div().text_size(11).text_color(t.dim).child(T.cxHow)));
    } else {
      body = div().flex_1();
    }

    const label = !a?.action ? T.nothing : a.needUpdate ? T.goUpdate(`Claude ${s.latest}`) : a.cxUpdate ? T.goUpdate(`Codex ${a.cx.latest}`) : T.goRestart(a.restarts);
    return v_flex().id("cu-dialog").size_full().min_h(0).p(18).gap(12).rounded(8).bg(t.popover).text_size(13)
      .child(head)
      .child(body)
      .child(h_flex().justify_end().gap(8).text_size(12)
        .child(btn("cu-refresh", T.recheck, false, (_e, cx) => this.refresh(cx), !this.running))
        .when(this.running, (el) => el.child(btn("cu-stop", T.stop, false, (_e, cx) => this.stopRun(cx))))
        .child(btn("cu-close", T.close, false, () => closeOverlay(props().overlay)))
        .when(!this.running && !this.done, (el) =>
          el.child(btn("cu-go", label, true, (_e, cx) => this.start(cx), Boolean(a?.action)))));
  }

  render(cx) {
    const t = theme();
    return this.isDialog() ? this.renderDialog(t) : this.renderCard(t);
  }
}
