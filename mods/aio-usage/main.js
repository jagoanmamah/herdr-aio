// AIO agent usage panel for Herdr (right column): Claude Code and, when used, Codex CLI and Antigravity CLI.
// Plan limits (5-hour / weekly) and, per Claude agent: context fill, total tokens of the session
// (main + sub-agents) and its cost. Data: usage.sh (transcripts + statusline.sh snapshots).

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, agents, run, theme, appHome, home, shared, setShared, checking, window, layout, focused, notify } from "herdr";
import { priceOf } from "./prices.js";
import { contextWarnings } from "./context.js";
import { afterTry } from "./move.js";
import { WARN_AT, used, best, nextFree, warnings, ctxLimit } from "./quota.js";

const NAME = "aio-usage";
const PROVIDERS = [["claude", "Claude"], ["codex", "Codex"], ["agy", "Antigravity"]];
const STALE_MIN = 10;  // plan limits older than this show their age
const script = () => `${appHome()}/mods/${NAME}/usage.sh`;
const mcpScript = () => `${appHome()}/mods/${NAME}/mcp.sh`;
const MCP_EVERY = 5 * 60 * 1000;
const pluginScript = () => `${appHome()}/mods/${NAME}/plugins.sh`;
const PLUGINS_EVERY = 60 * 1000;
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
const moveScript = () => `${appHome()}/mods/aio-update/updater.sh`;
const REFRESH_EVERY = 15000;
const QUOTA_EVERY = 60 * 1000;   // the quota warning also works while another tab is shown
const MCP_COLOR = { connected: "#22c55e", auth: "#facc15", failed: "#ef4444", disabled: null, unknown: null };

function usageCost(rows) {
  let usd = 0, known = true;
  for (const r of rows ?? []) {
    const p = priceOf(r.model);
    if (!p) { known = false; continue; }
    const k = r.speed === "fast" ? 2 : 1;
    const [inp, out, read] = p;
    usd += k * (r.input * inp + r.output * out + r.cacheRead * read + r.cacheWrite5m * inp * 1.25 + r.cacheWrite1h * inp * 2) / 1e6;
  }
  return { usd, known };
}
const tokensOf = (rows) => (rows ?? []).reduce((n, r) => n + r.input + r.output + r.cacheRead + r.cacheWrite5m + r.cacheWrite1h, 0);

const TEXT = {
  en: {
    title: "Claude usage", plan: "Plan limits", thisAgent: "this agent", h5: "5 hours", d7: "Weekly", resets: "resets",
    noPlan: "Shown after the next Claude reply (needs the statusLine).",
    active: (n) => `Active sessions (${n})`, outside: "Outside Herdr", total: "Total",
    tok: "tok", sub: (n) => `${n} sub-agent${n > 1 ? "s" : ""}`, ctx: "context", compacted: "just summarized", noData: "no reply yet",
    estimated: "≈ list price", days: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    hint: "Click an agent to open it. Cost is an estimate at API list price, not your bill.",
    notInstalled: (n) => `${n} is not installed on this Mac. See the Accounts tab.`, notLogged: "Not logged in. Log in from the Accounts tab.",
    noAgents: (n) => `No ${n} agent running.`, afterReply: "Limits show after its first reply.", agNoLine: "Numbers need Antigravity's statusLine: Accounts tab, Connect.", mcp: "MCP servers", mcpActive: (a, n) => `${a} active / ${n}`, mcpChecking: "checking…", checkFailed: "Check failed; trying again in a few minutes.", noAgent: "No Claude agent running.",
    mcpGroups: { connected: "Active", failed: "Failed", auth: "Needs login", disabled: "Disabled", unknown: "Unknown" },
    kinds: { connector: "claude.ai", remote: "remote", local: "local" },
    mcpChecked: (m) => m < 1 ? "checked just now" : `checked ${m} min ago`,
    mcpNote: "As a new Claude session in this folder would see them. Running sessions keep what they loaded at start.",
    plugins: "Plugins", plInstalled: "Installed", plBuiltin: "Built-in", plOn: "on", plOff: "off", plLocked: "locked by your organization",
    plCount: (on, n) => `${on} on / ${n}`,
    noCost: "cost n/a", resetsIn: "resets", title2: "Agent usage",
    left: (d, h) => d > 0 ? `${d}d ${h}h left` : `${h}h left`,
    expired: "already reset · new numbers after the next reply",
    move: "Move", moveHere: "Move the open agent here", moveSure: "Sure? Click again", cancel: "Cancel", close: "Close",
    moveBusy: (a, n) => `Moving “${a}” to ${n}…`, moveWait: (a, n) => `“${a}” moves to ${n} once it is done.`, moveFail: (a) => `“${a}” was not moved.`,
    moveTip: "Opens this conversation with that account in a new tab. This tab stays as it is.",
    moved: (n) => `Conversation opened on ${n}`, movedBody: "Continue in the new tab only; close the old one when you are happy. Its first message reads the whole conversation again, which can use a lot of quota.",
    moveErr: { timeout: "It was still busy after 30 minutes.", draft: "The agent has unsent text: send or clear it first.", no_messages: "Nothing to move yet: this agent has no messages.", not_logged_in: "That account is not logged in.",
      no_agent: "No Claude agent found in this tab.", no_account: "That account was not found.", failed: "Could not copy the conversation. Nothing was changed." },
    most: "most quota left", newAgent: "+ Agent", sugg: (n, p) => `Most quota left: ${n} (${p}% free)`,
    ctxFull: (n, p) => `${n}: context ${p}% full`, ctxFullBody: "Claude Code will soon summarize this conversation by itself, and details can get lost. Have the agent write down what matters, or go on in a new one.",
    ctxIdle: (n) => `${n}: may be summarized in about 10 minutes`, ctxIdleBody: (k) => `It has been idle for 45 minutes with ${k} of context. Reply before then if you still need the details.`,
    warnTitle: (n, w, p) => `${n}: ${w} quota ${p}% used`, warnReset: (r) => `Resets ${r}.`, warnW: { five_hour: "5-hour", seven_day: "weekly" },
    warnGo: (n, p) => `Click: agent on ${n} (${p}% free)`, warnNone: "No other account has quota left.", nextUp: (n, r) => `Others are used up; first back: ${n}, ${r}`,
    ago: (m) => m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`,
    asOf: (m) => `as of ${m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`} ago`,
  },
  id: {
    title: "Pemakaian Claude", plan: "Kuota paket", thisAgent: "agent ini", h5: "5 jam", d7: "Mingguan", resets: "reset",
    noPlan: "Tampil setelah balasan Claude berikutnya (butuh statusLine).",
    active: (n) => `Sesi aktif (${n})`, outside: "Di luar Herdr", total: "Total",
    tok: "token", sub: (n) => `${n} sub-agent`, ctx: "context", compacted: "baru diringkas", noData: "belum ada balasan",
    estimated: "≈ harga API", days: ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"],
    hint: "Klik agent untuk membukanya. Biaya = perkiraan harga API, bukan tagihan.",
    notInstalled: (n) => `${n} belum terpasang di Mac ini. Lihat tab Akun.`, notLogged: "Belum login. Login lewat tab Akun.",
    noAgents: (n) => `Tidak ada agent ${n} yang berjalan.`, afterReply: "Kuota tampil setelah balasan pertama.", agNoLine: "Angka butuh statusLine Antigravity: tab Accounts, Sambungkan.", mcp: "Server MCP", mcpActive: (a, n) => `${a} aktif / ${n}`, mcpChecking: "memeriksa…", checkFailed: "Gagal dicek; dicoba lagi beberapa menit lagi.", noAgent: "Tidak ada agent Claude yang berjalan.",
    mcpGroups: { connected: "Aktif", failed: "Gagal", auth: "Perlu login", disabled: "Nonaktif", unknown: "Tidak diketahui" },
    kinds: { connector: "claude.ai", remote: "remote", local: "lokal" },
    mcpChecked: (m) => m < 1 ? "dicek barusan" : `dicek ${m} menit lalu`,
    mcpNote: "Sesuai yang dilihat sesi Claude baru di folder ini. Sesi yang sudah berjalan memakai yang dimuat saat dibuka.",
    plugins: "Plugin", plInstalled: "Terpasang", plBuiltin: "Bawaan", plOn: "aktif", plOff: "mati", plLocked: "dikunci organisasi",
    plCount: (on, n) => `${on} aktif / ${n}`,
    noCost: "biaya n/a", resetsIn: "reset", title2: "Pemakaian agent",
    left: (d, h) => d > 0 ? `sisa ${d} hari ${h} jam` : `sisa ${h} jam`,
    expired: "sudah reset · angka baru setelah balasan berikutnya",
    move: "Pindahkan", moveHere: "Pindahkan agent yang terbuka ke sini", moveSure: "Yakin? Klik lagi", cancel: "Batal", close: "Tutup",
    moveBusy: (a, n) => `Memindahkan “${a}” ke ${n}…`, moveWait: (a, n) => `“${a}” pindah ke ${n} setelah selesai bekerja.`, moveFail: (a) => `“${a}” tidak dipindahkan.`,
    moveTip: "Membuka percakapan ini dengan akun itu di tab baru. Tab ini dibiarkan.",
    moved: (n) => `Percakapan dibuka di ${n}`, movedBody: "Lanjutkan di tab baru saja; tutup tab lama kalau sudah yakin. Pesan pertamanya membaca ulang seluruh percakapan, jadi bisa memakai banyak kuota.",
    moveErr: { timeout: "Masih sibuk setelah 30 menit.", draft: "Ada teks yang belum dikirim: kirim atau hapus dulu.", no_messages: "Belum ada yang dipindahkan: agent ini belum punya pesan.", not_logged_in: "Akun itu belum login.",
      no_agent: "Tidak ada agent Claude di tab ini.", no_account: "Akun itu tidak ditemukan.", failed: "Percakapan gagal disalin. Tidak ada yang berubah." },
    most: "sisa terbanyak", newAgent: "+ Agent", sugg: (n, p) => `Sisa kuota terbanyak: ${n} (${p}%)`,
    ctxFull: (n, p) => `${n}: konteks terisi ${p}%`, ctxFullBody: "Claude Code akan segera meringkas percakapan ini sendiri, dan detailnya bisa hilang. Minta agent mencatat hal penting, atau lanjutkan di agent baru.",
    ctxIdle: (n) => `${n}: bisa diringkas sekitar 10 menit lagi`, ctxIdleBody: (k) => `Sudah 45 menit menganggur dengan konteks ${k}. Balas sebelum itu kalau detailnya masih diperlukan.`,
    warnTitle: (n, w, p) => `${n}: kuota ${w} terpakai ${p}%`, warnReset: (r) => `Reset ${r}.`, warnW: { five_hour: "5 jam", seven_day: "mingguan" },
    warnGo: (n, p) => `Klik: agent di ${n} (sisa ${p}%)`, warnNone: "Tidak ada akun lain yang masih punya kuota.", nextUp: (n, r) => `Akun lain habis; paling cepat pulih ${n}, ${r}`,
    ago: (m) => m < 60 ? `${m} mnt lalu` : m < 1440 ? `${Math.floor(m / 60)} jam lalu` : `${Math.floor(m / 1440)} hr lalu`,
    asOf: (m) => `data ${m < 60 ? `${m} menit` : m < 1440 ? `${Math.floor(m / 60)} jam` : `${Math.floor(m / 1440)} hari`} lalu`,
  },
};

const fmtTok = (n) => n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "")}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`;
const fmtUsd = (n) => `$${n >= 100 ? n.toFixed(0) : n.toFixed(2)}`;
const pad = (n) => String(n).padStart(2, "0");

export default class ClaudeUsage extends View {
  init(_props, cx) {
    this.data = null;
    this.prov = "claude"; this.provFor = null;   // shown provider, and the agent it was last matched to
    this.error = null;
    this.mcp = { data: {}, at: {}, failed: {}, loading: null };       // data, at, failed: per "account|folder"
    this.plugins = { data: {}, at: {}, failed: {}, loading: null };
    this.plOpen = { installed: true, builtin: false };
    this.move = null;         // moving an agent: see move.js
    this.planOpen = {};       // account name -> its limits are unfolded
    this.mcpOpen = { connected: true, failed: true, auth: false, disabled: false, unknown: false };
    if (checking()) return;
    this.refresh(cx);
    this.checkQuota(cx);
    cx.timer.every(QUOTA_EVERY, (cx) => this.checkQuota(cx));
    cx.timer.every(5000, (cx) => { if (this.move?.phase === "wait" && !this.moving) this.runMove(cx); });
    // a short tick that only works while the Usage tab is on screen: opening it catches up within 3 s
    this.tickAt = Date.now();
    cx.timer.every(3000, (cx) => {
      if (window()?.visible === false || !onScreen(NAME)) return;
      if (this.prov === "claude") this.refreshMcp(cx);       // both only run when due, or when you move to an agent not checked yet
      if (this.prov === "claude") this.refreshPlugins(cx);
      if (Date.now() - this.tickAt < REFRESH_EVERY) return;
      this.tickAt = Date.now();
      this.refresh(cx);
    });
  }

  T() { const l = shared("aio.lang") ?? "en"; return TEXT[l] ?? TEXT.en; }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec(script(), [], { timeout: 30000 });
        const d = JSON.parse(r.stdout);
        if (d.error) throw new Error(d.error);
        this.data = d; this.error = null;
      } catch (e) { this.error = String(e?.message ?? e); }
      this.loading = false;
      cx.notify();
    });
  }

  labelOf(a) { return a.label ?? a.name; }

  // "tab.new" arguments for a Claude agent on that account, in the folder you are working in
  agentTab(a) {
    if (a.kind === "codex") return { name: `codex · ${this.labelOf(a)}`, folder: focused()?.cwd || home(),
      argv: a.configDir ? ["env", `CODEX_HOME=${a.configDir}`, "codex", "--no-daemon"] : ["codex", "--no-daemon"] };
    return { name: `claude · ${this.labelOf(a)}`, folder: focused()?.cwd || this.shownSession()?.cwd || home(),
      argv: a.configDir ? ["env", `CLAUDE_CONFIG_DIR=${a.configDir}`, "claude"] : ["claude"] };
  }

  // the terminal of the Claude agent you are looking at right now, or null: only that one can be moved
  movable() {
    const addr = agents().find((a) => a.focused)?.address;
    return addr && (this.data?.sessions ?? []).some((s) => s.terminal === addr) ? addr : null;
  }

  // Move: the first click asks, the second starts. While one is going the buttons are gone (moveCard shows it).
  clickMove(cx, account) {
    const m = this.move, terminal = this.movable();
    if (!terminal || m?.phase === "busy" || m?.phase === "wait") return;
    if (m?.phase === "sure" && m.account.name === account.name && m.terminal === terminal) {
      this.move = { ...m, phase: "busy", since: Date.now() };
      return this.runMove(cx);
    }
    const s = this.data.sessions.find((x) => x.terminal === terminal), a = agents().find((x) => x.address === terminal);
    const mine = this.move = { terminal, account, phase: "sure", agent: a?.pane_name ?? a?.tab_name ?? s.name ?? s.sessionId.slice(0, 8) };
    cx.timer.after(6000, (cx) => { if (this.move === mine) { this.move = null; cx.notify(); } });
    cx.notify();
  }
  runMove(cx) {
    const m = this.move, T = this.T();
    this.moving = true;
    cx.notify();
    cx.spawn(async (cx) => {
      let out;
      try { out = JSON.parse((await exec(moveScript(), ["move", m.terminal, m.account.name], { timeout: 60000 })).stdout); }
      catch (_e) { out = { error: "failed" }; }
      this.moving = false;
      if (this.move !== m) {   // cancelled during this try: take back the copy it may have made
        if (out.ok && out.file) exec("/bin/rm", ["-f", out.file]).catch(() => {});
        return;
      }
      this.move = afterTry(m, out, Date.now());
      if (out.ok) {
        run("tab.new", { name: `claude · ${this.labelOf(m.account)}`, folder: out.folder, argv: out.argv });
        notify({ title: T.moved(this.labelOf(m.account)), body: T.movedBody, level: "info", timeout: 20000 });
      } else if (this.move.error === "timeout") {
        notify({ title: T.moveFail(m.agent), body: T.moveErr.timeout, level: "warning", timeout: 20000 });
      }
      cx.notify();
    });
  }
  // the button to move the open agent to this account (primary: beside the suggestion)
  moveButton(t, account, primary) {
    const T = this.T(), sure = this.move?.phase === "sure" && this.move.account.name === account.name && this.move.terminal === this.movable();
    return div().id(`cu-move-${account.name}`).flex_none().px(7).py(2).rounded(5).text_size(11).cursor_pointer().tooltip(T.moveTip)
      .when(primary, (el) => el.bg(t.accent).text_color(t.accent_foreground))
      .when(!primary, (el) => el.border_1().border_color(t.border).text_color(t.muted))
      .hover((s) => s.opacity(0.85)).on_click((_e, cx) => this.clickMove(cx, account)).child(sure ? T.moveSure : primary ? T.move : T.moveHere);
  }
  canMove() { return Boolean(this.movable()) && !["busy", "wait"].includes(this.move?.phase); }
  // a move that is going or failed, by the name of its agent: the same whichever agent you look at
  moveCard(t) {
    const T = this.T(), m = this.move;
    if (!m || m.phase === "sure") return [];
    const name = this.labelOf(m.account), failed = m.phase === "error";
    return [h_flex().id("cu-moving").gap(6).items_center().px(8).py(6).rounded(6).border_1().border_color(failed ? "#ef4444" : t.accent).text_size(11)
      .child(div().flex_1().min_w(0).text_color(t.foreground).child(failed ? `${T.moveFail(m.agent)} ${T.moveErr[m.error] ?? T.moveErr.failed}`
        : m.phase === "wait" ? T.moveWait(m.agent, name) : T.moveBusy(m.agent, name)))
      .when(m.phase !== "busy", (el) => el.child(div().id("cu-move-end").flex_none().px(6).py(2).rounded(5).border_1().border_color(t.border).text_color(t.muted)
        .cursor_pointer().hover((s) => s.opacity(0.85)).on_click((_e, cx) => { this.move = null; cx.notify(); }).child(failed ? T.close : T.cancel)))];
  }

  // a toast before Claude Code summarizes a conversation by itself (rules in context.js)
  checkContext(d) {
    const T = this.T(), byAddress = new Map(agents().map((a) => [a.address, a]));
    const list = (d.sessions ?? []).filter((s) => byAddress.has(s.terminal)).map((s) => {
      const a = byAddress.get(s.terminal);
      return { ...s, id: s.sessionId, status: a.status, since: a.since, name: a.pane_name ?? a.tab_name };
    });
    const before = shared("aio.ctxWarned") ?? {}, r = contextWarnings(list, before, d.now * 1000);
    for (const w of r.list) {
      const s = list.find((x) => x.id === w.id), idle = w.kind === "idle";
      notify({ title: idle ? T.ctxIdle(s.name) : T.ctxFull(s.name, Math.round(s.pct)), body: idle ? T.ctxIdleBody(fmtTok(s.tokens)) : T.ctxFullBody,
        level: "warning", timeout: 20000, action: { name: "pane.focus", args: { terminal: s.terminal } } });
    }
    if (JSON.stringify(r.warned) !== JSON.stringify(before)) setShared("aio.ctxWarned", r.warned);
  }

  // a toast when an account in use passes WARN_AT, with the account that has the most left
  checkQuota(cx) {
    if (this.quotaLoading) return;
    this.quotaLoading = true;
    cx.spawn(async () => {
      try {
        const d = JSON.parse((await exec(script(), ["limits"], { timeout: 30000 })).stdout);
        const before = shared("aio.quotaWarned") ?? {}, T = this.T();
        this.checkContext(d);
        // Claude and Codex have quotas of their own, also under one email: keep their logins apart
        const codex = (d.codexAccounts ?? []).map((a) => ({ ...a, email: a.email ? `codex:${a.email}` : null }));
        const r = warnings([...(d.accounts ?? []), ...codex], before, d.now);
        for (const w of r.list) {
          const isCx = w.account.kind === "codex", pool = isCx ? codex : d.accounts;
          const b = best(pool, w.account, d.now), n = b ? null : nextFree(pool, w.account, d.now);
          notify({
            title: T.warnTitle(`${isCx ? "Codex " : ""}${this.labelOf(w.account)}`, T.warnW[w.window], Math.round(w.pct)),
            body: `${T.warnReset(this.resetText(w.resets_at))} ${b ? T.warnGo(this.labelOf(b.account), Math.round(b.left)) : n ? T.nextUp(this.labelOf(n.account), this.resetText(n.at)) : T.warnNone}`,
            level: "warning",
            timeout: 20000,
            action: b ? { name: "tab.new", args: this.agentTab(b.account) }
              : { name: "layout.select", args: { stack: "aio-right", child: NAME } },
          });
        }
        if (JSON.stringify(r.warned) !== JSON.stringify(before)) setShared("aio.quotaWarned", r.warned);
      } catch (_e) { /* next minute again */ }
      this.quotaLoading = false;
    });
  }

  // The Claude session the MCP and plugin cards are about: the agent you're looking at, else the last one you
  // looked at, else the first. Both depend on the account and the folder, so results are kept per pair.
  shownSession() {
    const sessions = (this.data?.sessions ?? []).filter((s) => s.cwd);
    const addr = agents().find((a) => a.focused)?.address;
    const s = sessions.find((x) => x.terminal && x.terminal === addr)
      ?? sessions.find((x) => x.sessionId === this.shownId) ?? sessions[0] ?? null;
    if (s) this.shownId = s.sessionId;
    return s;
  }
  keyOf(s) { return s ? `${s.account}|${s.cwd}` : null; }
  whereOf(s) {
    const label = (this.data?.accounts ?? []).find((x) => x.name === s.account)?.label ?? s.account;
    return `${label} · ${s.cwd.split("/").pop()}`;
  }

  // run one of the two checks for the shown session when its last result (or failed try) is older than `every`
  check(cx, slot, file, every, timeout, force) {
    const s = this.shownSession(), key = this.keyOf(s), st = this[slot];
    if (!s || st.loading || (!force && Date.now() - (st.at[key] ?? 0) < every)) return;
    st.loading = key;
    st.at[key] = Date.now();
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec(file, [...(s.configDir ? ["--config", s.configDir] : []), s.cwd], { timeout });
        const d = JSON.parse(r.stdout);
        if (d.error) throw new Error(d.error);
        st.data[key] = d; st.failed[key] = false;
      } catch (_e) { st.failed[key] = true; /* keep the last result */ }
      st.loading = null;
      cx.notify();
    });
  }
  // what a card says while it has no result for the shown session
  emptyText(slot, s) {
    const T = this.T(), st = this[slot], key = this.keyOf(s);
    if (!s) return this.data ? T.noAgent : T.mcpChecking;
    return st.failed[key] && st.loading !== key ? T.checkFailed : T.mcpChecking;
  }
  refreshMcp(cx, force) { this.check(cx, "mcp", mcpScript(), MCP_EVERY, 120000, force); }   // claude mcp list, ~8 s
  refreshPlugins(cx) { this.check(cx, "plugins", pluginScript(), PLUGINS_EVERY, 30000); }

  pluginsCard(t) {
    const T = this.T(), s = this.shownSession(), list = this.plugins.data[this.keyOf(s)]?.plugins;
    const card = v_flex().gap(8).p(12).rounded(8).bg(t.surface).border_1().border_color(t.border)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(11).font_semibold().text_color(t.muted).child(T.plugins.toUpperCase()))
        .when(Boolean(list), (el) => el.child(div().text_size(11).text_color(t.dim)
          .child(T.plCount(list.filter((x) => x.enabled).length, list.length)))));
    if (!list) return card.child(div().text_size(11.5).text_color(t.dim).child(this.emptyText("plugins", s)));
    for (const [key, label] of [["installed", T.plInstalled], ["builtin", T.plBuiltin]]) {
      const group = list.filter((x) => x.builtin === (key === "builtin"));
      if (!group.length) continue;
      const open = this.plOpen[key];
      card.child(h_flex().id(`cu-pl-${key}`).gap(6).items_center().cursor_pointer()
        .on_click((_e, cx) => { this.plOpen[key] = !open; cx.notify(); })
        .child(div().w(10).text_size(10).text_color(t.dim).child(open ? "▾" : "▸"))
        .child(div().flex_1().text_size(11.5).text_color(t.muted).child(`${label} (${group.length})`)));
      if (open) card.children(group.map((x) => h_flex().gap(6).pl(16).items_center().text_size(11.5)
        .child(div().flex_none().size(7).rounded(4).bg(x.enabled ? "#22c55e" : t.dim))
        .child(div().flex_1().truncate().text_color(x.enabled ? t.foreground : t.muted)
          .tooltip([x.summary, x.builtin ? null : x.source, x.locked ? T.plLocked : null].filter(Boolean).join(" · ") || x.name)
          .child(x.name))
        .child(div().flex_none().text_size(10).text_color(t.dim)
          .child(x.version ? `v${x.version}` : (x.locked ? "🔒" : (x.enabled ? T.plOn : T.plOff))))));
    }
    return card;
  }

  mcpCard(t) {
    const T = this.T(), s = this.shownSession(), m = this.mcp.data[this.keyOf(s)];
    const head = h_flex().items_center().gap(6)
      .child(div().flex_1().text_size(11).font_semibold().text_color(t.muted).child(T.mcp.toUpperCase()))
      .child(div().id("cu-mcp-reload").text_size(11).text_color(t.dim).cursor_pointer()
        .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.refreshMcp(cx, true))
        .child(this.mcp.loading ? T.mcpChecking : "↻"));
    const card = v_flex().gap(8).p(12).rounded(8).bg(t.surface).border_1().border_color(t.border).child(head);
    if (!m) return card.child(div().text_size(11.5).text_color(t.dim).child(this.emptyText("mcp", s)));

    for (const f of m.folders) {
      const active = f.servers.filter((x) => x.state === "connected").length;
      card.child(h_flex().gap(6).text_size(11.5)
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).tooltip(f.folder).child(this.whereOf(s)))
        .child(div().flex_none().text_color(t.muted).child(T.mcpActive(active, f.servers.length))));
      for (const state of ["connected", "failed", "auth", "disabled", "unknown"]) {
        const list = f.servers.filter((x) => x.state === state);
        if (!list.length) continue;
        const key = `${f.folder}|${state}`;
        const open = this.mcpOpen[key] ?? this.mcpOpen[state];
        card.child(h_flex().id(`cu-mcp-${key}`).gap(6).items_center().cursor_pointer()
          .on_click((_e, cx) => { this.mcpOpen[key] = !open; cx.notify(); })
          .child(div().w(10).text_size(10).text_color(t.dim).child(open ? "▾" : "▸"))
          .child(div().flex_none().size(7).rounded(4).bg(MCP_COLOR[state] ?? t.dim))
          .child(div().flex_1().text_size(11.5).text_color(t.muted).child(`${T.mcpGroups[state]} (${list.length})`)));
        if (open) card.children(list.map((x) => h_flex().gap(6).pl(16).text_size(11.5)
          .child(div().flex_1().truncate().text_color(state === "connected" ? t.foreground : t.muted)
            .tooltip(x.detail).child(x.name))
          .child(div().flex_none().text_size(10).text_color(t.dim).child(T.kinds[x.kind] ?? x.kind))));
      }
    }
    const mins = Math.floor((Date.now() / 1000 - m.checked_at) / 60);
    return card.child(div().text_size(10.5).text_color(t.dim).tooltip(T.mcpNote).child(T.mcpChecked(mins)));
  }

  resetText(epoch) {
    if (!epoch) return "";
    const T = this.T(), d = new Date(epoch * 1000), now = new Date();
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return d.toDateString() === now.toDateString() ? hm : `${T.days[d.getDay()]} ${hm}`;
  }

  // time left until a reset, e.g. "5d 17h left"; for the weekly window
  leftText(epoch) {
    if (!epoch) return "";
    const ms = epoch * 1000 - Date.now();
    if (ms <= 0) return "";
    const hours = Math.ceil(ms / 3600e3), d = Math.floor(hours / 24), h = hours % 24;
    return this.T().left(d, h);
  }

  quotaColor(p) { return p >= WARN_AT ? "#ef4444" : p >= 60 ? "#facc15" : "#22c55e"; }  // bright red / yellow / green
  bar(t, pct, h = 5) {
    const p = Math.max(0, Math.min(100, pct ?? 0));
    const color = this.quotaColor(p);
    return div().w_full().h(h).rounded(h).bg(t.raised).child(div().h_full().rounded(h).bg(color).w(`${p}%`));
  }

  // one account on one line: name, "most quota left", 5-hour and weekly use
  accountRow(t, x, open, isTop, now) {
    const at = x.rateLimits?.limits_at, mins = at ? Math.floor((now - at) / 60) : 0;
    const T = this.T(), pct = (w) => {
      const p = used(w, now);
      return div().flex_none().w(34).flex().justify_end().text_color(p == null ? t.dim : this.quotaColor(p)).child(p == null ? "—" : `${Math.round(p)}%`);
    };
    return h_flex().id(`cu-acct-${x.name}`).gap(5).items_center().text_size(11.5).cursor_pointer()
      .tooltip(`${x.email ?? ""}\n${T.h5} · ${T.d7}`)
      .on_click((_e, cx) => { this.planOpen[x.name] = !open; cx.notify(); })
      .child(div().flex_none().w(10).text_size(10).text_color(t.dim).child(open ? "▾" : "▸"))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(this.labelOf(x)))
      .when(isTop, (el) => el.child(div().flex_none().px(5).rounded(4).bg(t.hover).text_size(9.5).text_color("#22c55e").child(T.most)))
      .when(mins >= STALE_MIN, (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).tooltip(T.asOf(mins)).child(T.ago(mins))))
      .child(pct(x.rateLimits?.five_hour)).child(pct(x.rateLimits?.seven_day));
  }

  // the provider switch: always all three, so one that is not set up yet can be found; counts: {claude, codex, agy}
  providerTabs(t, counts) {
    return h_flex().id("cu-prov").flex_none().mx(10).mb(8).p(3).gap(3).rounded(8).bg(t.surface).border_1().border_color(t.border)
      .children(PROVIDERS.map(([kind, label]) => h_flex().id(`cu-prov-${kind}`).flex_1().min_w(0).py(4).gap(5).rounded(6).items_center().justify_center()
        .text_size(11.5).cursor_pointer()
        .when(this.prov === kind, (el) => el.bg(t.selected).text_color(t.foreground).font_semibold())
        .when(this.prov !== kind, (el) => el.text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)))
        .on_click((_e, cx) => { this.pickProvider(kind); cx.notify(); })
        .child(div().truncate().child(label))
        .when(counts[kind] > 0, (el) => el.child(div().flex_none().text_size(10).text_color(t.muted).child(`${counts[kind]}`)))));
  }

  pickProvider(kind) { this.prov = kind; }
  // opening an agent shows its provider; a choice made by hand stays until you open another agent
  followFocus() {
    const addr = agents().find((a) => a.focused)?.address, d = this.data;
    if (!addr || !d || addr === this.provFor) return;
    const kind = [["claude", d.sessions], ["codex", d.codex], ["agy", d.agy]].find(([, l]) => (l ?? []).some((x) => x.terminal === addr))?.[0];
    if (kind) { this.prov = kind; this.provFor = addr; }
  }

  planCard(t) {
    const T = this.T(), rl = this.data?.rateLimits;
    // a window past its reset no longer says anything about the current one
    const expired = (w) => Boolean(w?.resets_at) && w.resets_at * 1000 <= Date.now();
    const line = (label, w, showLeft = label === T.d7) => v_flex().gap(4)
      .child(h_flex().text_size(11.5)
        .child(div().flex_1().text_color(t.foreground).child(label))
        .child(div().text_color(t.muted).child(w && !expired(w) ? `${Math.round(w.used_percentage)}%` : "—")))
      .child(this.bar(t, expired(w) ? 0 : w?.used_percentage))
      .child(div().text_size(10.5).text_color(t.dim).child(expired(w) ? T.expired : w?.resets_at
        ? `${T.resets} ${this.resetText(w.resets_at)}${showLeft && this.leftText(w.resets_at) ? ` · ${this.leftText(w.resets_at)}` : ""}`
        : ""));
    const sub = (label) => div().pt(2).text_size(10.5).font_semibold().text_color(t.dim).child(label);
    // the login these numbers belong to
    const who = (email) => div().mt(-6).text_size(10.5).text_color(t.dim).truncate().child(email ?? "");
    let card = v_flex().gap(10).p(12).rounded(8).bg(t.surface).border_1().border_color(t.border)
      .child(div().text_size(11).font_semibold().text_color(t.muted).child(T.plan.toUpperCase()));
    const age = (x) => Math.floor((Date.now() / 1000 - (x.rateLimits.limits_at ?? Date.now() / 1000)) / 60);
    const note = (text) => card.child(div().text_size(11.5).text_color(t.dim).child(text));
    if (this.prov === "codex") {
      const cx = this.data?.codexAccounts ?? [];
      if (!cx.length) return note(this.data ? T.notInstalled("Codex") : T.mcpChecking);
      for (const x of cx) {
        if (cx.length > 1 || x.name !== "default") card = card.child(sub(this.labelOf(x).toUpperCase()));
        if (x.email) card = card.child(who(x.email));
        if (!x.rateLimits) { card = note(x.loggedIn ? T.afterReply : T.notLogged); continue; }
        if (age(x) >= STALE_MIN) card = card.child(div().mt(-6).text_size(10.5).text_color(t.dim).child(T.asOf(age(x))));
        // some Codex plans have only one of the two windows
        if (x.rateLimits.five_hour) card = card.child(line(T.h5, x.rateLimits.five_hour));
        if (x.rateLimits.seven_day) card = card.child(line(T.d7, x.rateLimits.seven_day));
      }
      return card;
    }
    if (this.prov === "agy") {
      const ag = this.data?.agyAccount;
      if (!ag) return note(!this.data ? T.mcpChecking : this.data.installed?.agy ? T.agNoLine : T.notInstalled("Antigravity CLI"));
      const mins = Math.floor((Date.now() / 1000 - ag.at) / 60);
      card = card.child(who([ag.email, ag.plan].filter(Boolean).join(" · ")));
      if (mins >= STALE_MIN) card = card.child(div().mt(-6).text_size(10.5).text_color(t.dim).child(T.asOf(mins)));
      return card.children(ag.quota.map((q) => line(q.id, q, true)));
    }
    card = card.children(this.moveCard(t));
    // Claude accounts (aio-accounts): every account that has limits or running agents; the account of the
    // agent you're looking at comes first and is marked, so its numbers are the ones on top
    const sessions = this.data?.sessions ?? [];
    const focusAcct = this.shownSession()?.account ?? null;
    let groups = (this.data?.accounts ?? []).filter((x) => x.rateLimits || sessions.some((y) => y.account === x.name));
    if (groups.length === 0 && this.data?.planAccount) groups = [this.data.planAccount];
    groups.sort((a, b) => (b.name === focusAcct) - (a.name === focusAcct));
    const limits = (el, x) => x.rateLimits
      ? el.when(age(x) >= STALE_MIN, (e) => e.child(div().mt(-6).text_size(10.5).text_color(t.dim).child(T.asOf(age(x)))))
        .child(line(T.h5, x.rateLimits.five_hour)).child(line(T.d7, x.rateLimits.seven_day))
      : el.child(div().text_size(11.5).text_color(t.dim).child(T.noPlan));
    if (groups.length > 1) {
      // your account in full, the others on one line each (click to unfold)
      const now = Date.now() / 1000, current = groups.find((x) => x.name === focusAcct) ?? null;
      const top = best(this.data.accounts, current, now), later = top ? null : nextFree(this.data.accounts, current, now);
      const worstOf = (x) => Math.max(used(x?.rateLimits?.five_hour, now) ?? 0, used(x?.rateLimits?.seven_day, now) ?? 0);
      const offer = Boolean(current && top && worstOf(current) >= WARN_AT);
      for (const x of groups) {
        const mine = x === current, open = mine || this.planOpen[x.name];
        if (mine) card = card.child(div().pt(2).text_size(10.5).font_semibold().text_color(t.accent)
          .child(`${this.labelOf(x).toUpperCase()} · ${T.thisAgent}`));
        else card = card.child(this.accountRow(t, x, open, x.name === top?.account.name, now));
        if (open) card = limits(card.child(who(x.email)), x);
        // the suggested account already has its button at the top while that is shown
        if (open && !mine && x.email && !(offer && x.name === top.account.name) && this.canMove()) card = card.child(h_flex().child(this.moveButton(t, x, false)));
        const worst = worstOf(x);
        if (mine && offer) card = card.child(h_flex().gap(6).items_center().text_size(11)
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(T.sugg(this.labelOf(top.account), Math.round(top.left))
            + (now - (top.account.rateLimits.limits_at ?? now) >= STALE_MIN * 60 ? ` · ${T.ago(Math.floor((now - top.account.rateLimits.limits_at) / 60))}` : "")))
          .when(!this.movable(), (el) => el.child(div().id("cu-top-new").flex_none().px(7).py(2).rounded(5).cursor_pointer().bg(t.accent).text_color(t.accent_foreground)
            .hover((s) => s.opacity(0.85)).on_click(() => run("tab.new", this.agentTab(top.account))).child(T.newAgent)))
          .when(this.canMove(), (el) => el.child(this.moveButton(t, top.account, true))));
        else if (mine && later && worst >= WARN_AT) card = card.child(div().text_size(11).text_color(t.muted)
          .child(T.nextUp(this.labelOf(later.account), this.resetText(later.at))));
      }
    } else if (groups.length === 1) {
      card = card.child(who(groups[0].email));
      card = limits(card, groups[0]);
    } else {
      card = card.child(div().text_size(11.5).text_color(t.dim).child(T.noPlan));
    }
    return card;
  }

  agentCard(t, s, herdrAgent) {
    const T = this.T(), sl = s.statusline;
    const all = [...(s.byModel ?? []), ...(s.subagents ?? [])];
    const tokens = tokensOf(all);
    const est = usageCost(all);
    const cost = sl?.cost ?? est.usd;
    const ctxPct = sl?.ctxPct ?? null;
    const ctxTok = sl?.ctxTokens || s.context;
    const ctxSize = sl?.ctxSize ?? 1000000;
    const limit = ctxLimit(ctxPct, ctxTok, ctxSize);
    const status = herdrAgent?.status ?? (s.status === "busy" ? "working" : "idle");
    const title = herdrAgent ? (herdrAgent.pane_name ?? herdrAgent.tab_name) : (s.name ?? s.sessionId.slice(0, 8));
    const where = (herdrAgent ? herdrAgent.space_name : (s.cwd ?? "").split("/").pop())
      + (s.account && s.account !== "default"
        ? ` · ${(this.data?.accounts ?? []).find((x) => x.name === s.account)?.label ?? s.account}` : "");
    const model = (s.model ?? "").replace(/^claude-/, "").replace(/-(\d+)-(\d+)$/, " $1.$2").replace(/-(\d+)$/, " $1");
    const hasSub = (s.subagents ?? []).some((r) => r.output > 0);

    return v_flex().id(`cu-a-${s.sessionId}`).gap(6).p(10).rounded(8).bg(t.surface).border_1()
      .border_color(herdrAgent?.focused ? t.accent : t.border)
      .when(Boolean(herdrAgent), (el) => el.cursor_pointer().hover((st) => st.bg(t.hover))
        .on_click(() => run("pane.focus", { terminal: herdrAgent.address })))
      .child(h_flex().gap(7).items_center()
        .child(div().flex_none().size(7).rounded(4).bg(t[status] ?? t.idle))
        .child(div().flex_1().truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(title))
        .child(div().flex_none().text_size(10.5).text_color(t.dim).child(model)))
      .child(div().text_size(10.5).text_color(t.dim).truncate().child(where))
      .child(tokens === 0 && !sl?.ctxTokens
        ? div().text_size(11).text_color(t.dim).child(T.noData)
        : v_flex().gap(4)
          .child(h_flex().text_size(11)
            .child(div().flex_1().text_color(t.muted).child(T.ctx))
            .child(div().text_color(s.compacted ? t.dim : t.foreground).child(s.compacted ? T.compacted :
              `${ctxPct != null ? Math.round(ctxPct) + "% · " : ""}${fmtTok(ctxTok)}${limit ? ` / ${limit === ctxSize ? "" : "~"}${fmtTok(limit)}` : ""}`)))
          .child(this.bar(t, s.compacted ? 0 : ctxPct ?? (ctxTok / ctxSize) * 100, 4))
          .child(h_flex().gap(6).text_size(11).text_color(t.muted)
            .child(div().child(`${fmtTok(tokens)} ${T.tok}`))
            .child(div().text_color(t.dim).child("·"))
            .child(div().text_color(t.foreground).child(`${est.known || sl?.cost != null ? "" : "≥"}${fmtUsd(cost)}`))
            .when(hasSub, (el) => el.child(div().text_color(t.dim).child("·"))
              .child(div().child(T.sub((s.subagents ?? []).filter((r) => r.output > 0).length))))));
  }

  // Codex and Antigravity agents, brought to one shape
  codexCard(t, c0, herdrAgent) {
    const agy = c0.agent === "agy", kind = agy ? "agy" : "codex";
    const c = !agy ? c0 : { ...c0, tokens: { total: c0.tokens ?? 0 }, contextWindow: c0.ctxSize, context: (c0.ctxPct ?? 0) / 100 * (c0.ctxSize ?? 0) };
    const T = this.T(), tok = c.tokens ?? {};
    const status = herdrAgent?.status ?? (c.waiting ? "blocked" : agy && c.state && c.state !== "idle" ? "working" : "idle");
    const title = herdrAgent ? (herdrAgent.pane_name ?? herdrAgent.tab_name) : c.title || `${kind} ${c.pid}`;
    const acct = !agy && c.account && c.account !== "default" ? (this.data?.codexAccounts ?? []).find((x) => x.name === c.account) : null;
    const where = (herdrAgent ? herdrAgent.space_name : (c.cwd ?? "").split("/").pop()) + (acct ? ` · ${this.labelOf(acct)}` : "");
    const size = c.contextWindow ?? 0, used = c.context ?? 0;
    return v_flex().id(`cu-${kind}-${c.pid}`).gap(6).p(10).rounded(8).bg(t.surface).border_1()
      .border_color(herdrAgent?.focused ? t.accent : t.border)
      .when(Boolean(herdrAgent), (el) => el.cursor_pointer().hover((st) => st.bg(t.hover))
        .on_click(() => run("pane.focus", { terminal: herdrAgent.address })))
      .child(h_flex().gap(7).items_center()
        .child(div().flex_none().size(7).rounded(4).bg(t[status] ?? t.idle))
        .child(div().flex_1().truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(title))
        .child(div().flex_none().px(4).rounded(3).bg(t.hover).text_size(9.5).text_color(t.muted).child(agy ? "AGY" : "CODEX"))
        .child(div().flex_none().text_size(10.5).text_color(t.dim).child(c.model ?? "")))
      .child(div().text_size(10.5).text_color(t.dim).truncate().child(where))
      .child(!tok.total
        ? div().text_size(11).text_color(t.dim).child(agy && !c.captured_at ? T.agNoLine : T.noData)
        : v_flex().gap(4)
          .when(size > 0, (el) => el
            .child(h_flex().text_size(11)
              .child(div().flex_1().text_color(t.muted).child(T.ctx))
              .child(div().text_color(t.foreground).child(`${Math.round((used / size) * 100)}% · ${fmtTok(used)} / ${fmtTok(size)}`)))
            .child(this.bar(t, (used / size) * 100, 4)))
          .child(h_flex().gap(6).text_size(11).text_color(t.muted)
            .child(div().child(`${fmtTok(tok.total)} ${T.tok}`))
            .child(div().text_color(t.dim).child("·"))
            .child(c.cost != null ? div().text_color(t.foreground).child(fmtUsd(c.cost))
              : div().text_color(t.dim).tooltip(agy ? "Antigravity: no cost reported" : "Codex: no list price table").child(T.noCost))
            .when((c.subagents ?? 0) > 0, (el) => el.child(div().text_color(t.dim).child("·")).child(div().child(T.sub(c.subagents))))));
  }

  render(cx) {
    const t = theme(), T = this.T(), d = this.data;
    const byAddr = Object.fromEntries(agents().map((a) => [a.address, a]));
    this.followFocus();
    const prov = this.prov, provName = PROVIDERS.find(([k]) => k === prov)[1];
    const sessions = prov === "claude" ? d?.sessions ?? [] : [];
    const inHerdr = sessions.filter((s) => s.terminal && byAddr[s.terminal]);
    const outside = sessions.filter((s) => !(s.terminal && byAddr[s.terminal]));
    const totalCost = sessions.reduce((n, s) => {
      const all = [...(s.byModel ?? []), ...(s.subagents ?? [])];
      return n + (s.statusline?.cost ?? usageCost(all).usd);
    }, 0) + (prov === "agy" ? d?.agy ?? [] : []).reduce((n, c) => n + (c.cost ?? 0), 0);
    const codex = prov === "claude" ? [] : d?.[prov] ?? [];   // Codex and Antigravity are both drawn by codexCard
    const none = sessions.length + codex.length === 0;
    const cxIn = codex.filter((c) => c.terminal && byAddr[c.terminal]);
    const cxOut = codex.filter((c) => !(c.terminal && byAddr[c.terminal]));
    const totalTok = sessions.reduce((n, s) => n + tokensOf([...(s.byModel ?? []), ...(s.subagents ?? [])]), 0)
      + codex.reduce((n, c) => n + (c.tokens?.total ?? (typeof c.tokens === "number" ? c.tokens : 0)), 0);

    const section = (label) => div().pt(4).text_size(11).font_semibold().text_color(t.muted).child(label.toUpperCase());

    return v_flex().id("cu-usage").size_full().min_h(0).bg(t.chrome).text_color(t.foreground)
      .child(h_flex().h(46).flex_none().px(14).items_center()
        .child(div().flex_1().text_size(13).font_semibold().child(T.title2))
        .child(div().id("cu-reload").text_size(12).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => this.refresh(cx)).child("↻")))
      .child(this.providerTabs(t, { claude: d?.sessions?.length ?? 0, codex: d?.codex?.length ?? 0, agy: d?.agy?.length ?? 0 }))
      .child(v_flex().id("cu-scroll").flex_1().min_h(0).overflow_y_scrollbar().px(10).pb(12).gap(8)
        .when(Boolean(this.error), (el) => el.child(div().text_size(11.5).text_color(t.blocked).child(this.error)))
        .child(this.planCard(t))
        .when(!none, (el) => el.child(h_flex().px(2).text_size(11).text_color(t.muted)
          .child(div().flex_1().child(T.total))
          .child(div().child(`${fmtTok(totalTok)} ${T.tok} · ${prov === "codex" ? T.noCost : fmtUsd(totalCost)}`))))
        .child(section(T.active(inHerdr.length + cxIn.length)))
        .when(none && Boolean(d), (el) => el.child(div().px(2).text_size(11.5).text_color(t.dim).child(T.noAgents(provName))))
        .children(inHerdr.map((s) => this.agentCard(t, s, byAddr[s.terminal])))
        .children(cxIn.map((c) => this.codexCard(t, c, byAddr[c.terminal])))
        .when(outside.length + cxOut.length > 0, (el) => el.child(section(`${T.outside} (${outside.length + cxOut.length})`))
          .children(outside.map((s) => this.agentCard(t, s, null)))
          .children(cxOut.map((c) => this.codexCard(t, c, null))))
        .when(prov === "claude", (el) => el.child(div().pt(4).child(this.mcpCard(t))).child(this.pluginsCard(t)))
        .when(!none, (el) => el.child(div().pt(4).text_size(10.5).text_color(t.dim).child(T.hint))));
  }
}
