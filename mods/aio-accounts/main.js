// AIO accounts for Herdr: several Claude Code accounts side by side, each one a CLAUDE_CONFIG_DIR folder.
// Add / rename / remove accounts here (saved in <app home>/data/aio-accounts.json), log in, see each
// account's plan limits and agents, and open a new agent with any account. Data: accounts.sh.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, run, theme, appHome, home, shared, checking, window, layout, focused, spaces, panes, readTextFile, writeTextFile, setShared } from "herdr";
import { planTab } from "./tab-names.js";

const NAME = "aio-accounts";
const CONFIRM_MS = 6000;
const script = () => `${appHome()}/mods/${NAME}/accounts.sh`;
const file = () => `${appHome()}/data/aio-accounts.json`;
const GREEN = "#22c55e", YELLOW = "#facc15", RED = "#ef4444";
const REFRESH_EVERY = 30000;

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
    title: "Claude accounts", add: "+ Account", newAgent: "+ Agent", login: "Log in", notLogged: "not logged in",
    agents: (n) => `${n} agent${n === 1 ? "" : "s"}`, outside: "outside Herdr", def: "default", makeDefault: "Make default", rename: "Rename",
    remove: "Remove", sure: "Sure?", sureLive: (n) => `Sure? ${n} agent${n === 1 ? "" : "s"} still running`, save: "Save", cancel: "Cancel", namePh: "account name, e.g. work",
    share: "Reuse settings, MCP, plugins, skills and CLAUDE.md of the main account",
    badName: "Use letters, numbers, - or _ (max 24).", badFile: "data/aio-accounts.json can't be read. Repair or delete it and restart Herdr; until then nothing is saved.", taken: "That name is already used.",
    noLimits: "limits shown after its first reply", h5: "5h", d7: "7d",
    hint: "Each account is its own Claude login. New agents open with the default account; use + Agent on an account for another one. Removing an account only takes it off this list; its folder stays.",
    main: "main (~/.claude)",
  },
  id: {
    title: "Akun Claude", add: "+ Akun", newAgent: "+ Agent", login: "Login", notLogged: "belum login",
    agents: (n) => `${n} agent`, outside: "di luar Herdr", def: "bawaan", makeDefault: "Jadikan bawaan", rename: "Ganti nama",
    remove: "Hapus", sure: "Yakin?", sureLive: (n) => `Yakin? ${n} agent masih berjalan`, save: "Simpan", cancel: "Batal", namePh: "nama akun, mis. kantor",
    share: "Pakai setelan, MCP, plugin, skill dan CLAUDE.md dari akun utama",
    badName: "Pakai huruf, angka, - atau _ (maks 24).", badFile: "data/aio-accounts.json tidak bisa dibaca. Perbaiki atau hapus lalu buka ulang Herdr; sebelum itu tidak ada yang disimpan.", taken: "Nama itu sudah dipakai.",
    noLimits: "kuota tampil setelah balasan pertama", h5: "5j", d7: "7h",
    hint: "Tiap akun punya login Claude sendiri. Agent baru memakai akun bawaan; pakai + Agent di akun lain untuk akun itu. Hapus hanya mengeluarkan akun dari daftar; foldernya tetap ada.",
    main: "utama (~/.claude)",
  },
};

export default class AioAccounts extends View {
  init(_props, cx) {
    this.cfg = { accounts: [], defaultAccount: "default", share: true };
    this.cfgText = null;
    this.status = null;
    this.form = null;          // { mode: "add" | "rename", target, error }
    this.confirm = null;       // account name waiting for a second click on Remove
    this.hover = null;
    this.input = InputState.new({ placeholder: "kantor / work" });
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.input.on("change", (_e, cx) => { if (this.form) this.form.error = null; cx.notify(); });
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        this.cfgText = await readTextFile(file());
        if (this.cfgText) this.cfg = { ...this.cfg, ...JSON.parse(this.cfgText) };
      } catch (_e) { this.broken = true; }   // never save over a list we could not read
      this.refresh(cx);
    });
    // a short tick that only works while the Accounts tab is on screen: opening it catches up within 3 s
    this.tickAt = Date.now();
    cx.timer.every(3000, (cx) => {
      if (window()?.visible === false || !onScreen(NAME) || Date.now() - this.tickAt < REFRESH_EVERY) return;
      this.tickAt = Date.now();
      this.refresh(cx);
    });
    // tabs this mod opened ("claude · <account>") follow the session's topic: "<topic> · <account>"
    cx.timer.every(3000, () => this.syncTabNames());
  }

  // Rename agent tabs after the terminal title Claude sets (rules in tab-names.js). Which tabs are ours is kept in
  // the shared value "aio.tabs" = {<tab id>: {suffix, names}}, so a name you typed stays, also after a restart.
  syncTabNames() {
    const accounts = new Set([this.label("default"), ...this.cfg.accounts.map((a) => a.name)]);
    const lead = new Map();
    for (const p of panes()) {
      if (!p.terminal || !p.program?.agent) continue;
      if (!lead.has(p.tab) || p.focused) lead.set(p.tab, p);
    }
    if (lead.size === 0) return;
    const saved = shared("aio.tabs"), next = { ...(saved ?? {}) };
    let changed = !saved;
    for (const tab of spaces().flatMap((s) => s.tabs)) {
      const p = lead.get(tab.id);
      if (!p || !tab.named) continue;
      const plan = planTab({ name: tab.name, title: p.title, program: p.program?.name, terminal: p.terminal,
        rec: next[tab.id], accounts, adopt: !saved });
      if (!plan) { if (next[tab.id]) { delete next[tab.id]; changed = true; } continue; }
      if (plan.rec !== next[tab.id]) { next[tab.id] = plan.rec; changed = true; }
      if (tab.name !== plan.want) run("tab.rename", { id: tab.id, name: plan.want });
    }
    if (!changed) return;
    const ids = Object.keys(next);   // closed tabs: keep the newest 200
    for (const id of ids.slice(0, Math.max(0, ids.length - 200))) delete next[id];
    setShared("aio.tabs", next);
  }

  T() { const l = shared("aio.lang") ?? "en"; return TEXT[l] ?? TEXT.en; }

  // shown name: the main account (~/.claude) keeps the id "default" but can carry a name of your own
  label(name) { return name === "default" ? (this.cfg.mainName || "default") : name; }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec(script(), ["status"], { timeout: 30000 });
        const d = JSON.parse(r.stdout);
        if (d.error) throw new Error(d.error);
        this.status = d; this.error = null;
      } catch (e) { this.error = String(e?.message ?? e); }
      this.loading = false;
      cx.notify();
    });
  }

  async save(patch) {
    if (this.broken) throw new Error(this.T().badFile);
    const next = { ...this.cfg, ...patch };
    const text = JSON.stringify(next, null, 2) + "\n";
    await exec("/bin/mkdir", ["-p", `${appHome()}/data`]);
    try { await writeTextFile(file(), text, this.cfgText); }
    catch (_e) { this.cfgText = await readTextFile(file()); await writeTextFile(file(), text, this.cfgText); }
    this.cfg = next; this.cfgText = text;
  }

  dirOf(name) {
    if (name === "default") return `${home()}/.claude`;
    return this.cfg.accounts.find((a) => a.name === name)?.dir ?? null;
  }

  // A new tab running claude with that account, in the folder you are working in.
  openAgent(name, label) {
    const dir = this.dirOf(name);
    const folder = focused()?.cwd || spaces().find((s) => s.active)?.folder || home();
    const argv = name === "default" ? ["claude"] : ["env", `CLAUDE_CONFIG_DIR=${dir}`, "claude"];
    run("tab.new", { name: label ?? `claude · ${this.label(name)}`, folder, argv });
  }

  startForm(mode, target) {
    this.form = { mode, target, error: null };
    this.input.set_value(mode === "rename" ? this.label(target) : "");
    this.input.focus();
  }

  submit(cx) {
    const T = this.T(), f = this.form;
    if (!f) return;
    const name = this.input.value().trim();
    if (!/^[A-Za-z0-9_-]{1,24}$/.test(name)) { f.error = T.badName; cx.notify(); return; }
    const main = f.mode === "rename" && f.target === "default";
    const used = (!main && (name === "default" || name === this.cfg.mainName))
      || this.cfg.accounts.some((a) => a.name === name && a.name !== f.target);
    if (used) { f.error = T.taken; cx.notify(); return; }
    cx.spawn(async (cx) => { try {
      if (f.mode === "add") {
        const dir = `${home()}/.claude-accounts/${name}`;
        const r = await exec(script(), ["init", dir, ...(this.cfg.share ? ["share"] : [])], { timeout: 30000 });
        let out = null; try { out = JSON.parse(r.stdout); } catch (_e) { /* no answer: failed */ }
        if (!out?.ok) throw new Error(out?.error ?? (r.stderr?.trim() || "init failed"));
        await this.save({ accounts: [...this.cfg.accounts, { name, dir }] });
        this.openAgent(name, `login · ${name}`);   // log in there with /login
      } else if (main) {
        await this.save({ mainName: name === "default" ? null : name });
      } else {
        const accounts = this.cfg.accounts.map((a) => (a.name === f.target ? { ...a, name } : a));
        const defaultAccount = this.cfg.defaultAccount === f.target ? name : this.cfg.defaultAccount;
        await this.save({ accounts, defaultAccount });
      }
      this.form = null;
      this.input.blur();
      this.refresh(cx);
    } catch (e) { f.error = String(e?.message ?? e); }
      cx.notify();
    });
  }

  remove(cx, name) {
    if (this.confirm !== name) {
      this.confirm = name;
      const at = this.confirmAt = Date.now();   // a click much later must not remove
      cx.timer.after(CONFIRM_MS, (cx) => { if (this.confirmAt === at) { this.confirm = null; cx.notify(); } });
      cx.notify(); return;
    }
    this.confirm = null;
    cx.notify();
    if (this.broken) return;   // the banner says why
    cx.spawn(async (cx) => {
      await this.save({
        accounts: this.cfg.accounts.filter((a) => a.name !== name),
        defaultAccount: this.cfg.defaultAccount === name ? "default" : this.cfg.defaultAccount,
      });
      this.refresh(cx);
    });
  }

  setDefault(cx, name) { if (!this.broken) cx.spawn(async (cx) => { await this.save({ defaultAccount: name }); cx.notify(); }); }

  bar(t, label, w) {
    if (w?.resets_at && w.resets_at * 1000 <= Date.now()) w = null;  // already reset: the old % means nothing
    const p = Math.max(0, Math.min(100, w?.used_percentage ?? 0));
    const color = p >= 85 ? RED : p >= 60 ? YELLOW : GREEN;
    return h_flex().flex_1().gap(5).items_center().text_size(10.5)
      .child(div().flex_none().w(18).text_color(t.dim).child(label))
      .child(div().flex_1().h(4).rounded(2).bg(t.hover).child(div().h_full().rounded(2).bg(color).w(`${p}%`)))
      .child(div().flex_none().w(28).text_color(t.muted).child(w ? `${Math.round(p)}%` : "—"));
  }

  link(t, id, label, onClick, color) {
    return div().id(id).flex_none().text_size(10.5).text_color(color ?? t.dim).cursor_pointer()
      .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => onClick(cx)).child(label);
  }

  button(t, id, label, onClick, primary) {
    return div().id(id).flex_none().px(8).py(3).rounded(5).text_size(11).cursor_pointer()
      .when(primary, (el) => el.bg(t.accent).text_color(t.accent_foreground))
      .when(!primary, (el) => el.border_1().border_color(t.border).text_color(t.muted))
      .hover((s) => s.opacity(0.85)).on_click((_e, cx) => onClick(cx)).child(label);
  }

  accountCard(t, a) {
    const T = this.T(), isDefault = this.cfg.defaultAccount === a.name, main = a.name === "default";
    const hovered = this.hover === a.name, rl = a.rateLimits;
    const who = a.loggedIn ? [a.email, a.org].filter(Boolean).join(" · ") : T.notLogged;
    return v_flex().id(`aa-${a.name}`).gap(6).p(10).rounded(8).bg(t.surface).border_1()
      .border_color(isDefault ? t.accent : t.border)
      .on_hover((h, cx) => { this.hover = h ? a.name : (this.hover === a.name ? null : this.hover); cx.notify(); })
      .child(h_flex().gap(7).items_center()
        .child(div().flex_none().size(7).rounded(4).bg(a.loggedIn ? GREEN : t.dim))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(this.label(a.name)))
        .when(isDefault, (el) => el.child(div().flex_none().px(5).rounded(4).bg(t.hover).text_size(9.5).text_color(t.muted).child(T.def.toUpperCase())))
        .child(a.loggedIn
          ? this.button(t, `aa-new-${a.name}`, T.newAgent, () => this.openAgent(a.name), false)
          : this.button(t, `aa-login-${a.name}`, T.login, () => this.openAgent(a.name, `login · ${this.label(a.name)}`), true)))
      .child(div().text_size(10.5).text_color(a.loggedIn ? t.muted : YELLOW).truncate().tooltip(main ? T.main : a.dir).child(who))
      .when(a.loggedIn, (el) => el.child(rl
        ? h_flex().gap(10).child(this.bar(t, T.h5, rl.five_hour)).child(this.bar(t, T.d7, rl.seven_day))
        : div().text_size(10.5).text_color(t.dim).child(T.noLimits)))
      .child(h_flex().gap(10).items_center()
        .child(div().flex_1().text_size(10.5).text_color(t.dim).child(T.agents(a.agents)))
        .when(hovered && !isDefault, (el) => el.child(this.link(t, `aa-def-${a.name}`, T.makeDefault, (cx) => this.setDefault(cx, a.name))))
        .when(hovered, (el) => el
          .child(this.link(t, `aa-ren-${a.name}`, T.rename, (cx) => { this.startForm("rename", a.name); cx.notify(); })))
        .when(hovered && !main, (el) => el
          .child(this.link(t, `aa-rm-${a.name}`, this.confirm === a.name ? (a.agents > 0 ? T.sureLive(a.agents) : T.sure) : T.remove, (cx) => this.remove(cx, a.name), this.confirm === a.name ? RED : null))))
      .when((a.agentList || []).length > 0, (el) => el.child(this.agentRows(t, a)));
  }

  // which agents run on this account: "space / tab", click to go there
  agentRows(t, a) {
    const T = this.T();
    let list = v_flex().gap(1);
    for (const g of a.agentList) {
      const label = g.where || (g.terminal ? g.terminal : `${T.outside} · ${(g.cwd || "").split("/").pop()}`);
      let row = h_flex().id(`aa-ag-${a.name}-${g.pid}`).gap(6).items_center().px(4).py(2).rounded(4)
        .child(div().flex_none().size(5).rounded(3).bg(g.terminal ? t.accent : t.dim))
        .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(g.terminal ? t.muted : t.dim).child(label));
      if (g.terminal) row = row.hover((s) => s.bg(t.hover)).on_click(() => run("pane.focus", { terminal: g.terminal }));
      list = list.child(row);
    }
    return list;
  }

  formCard(t) {
    const T = this.T(), f = this.form;
    return v_flex().gap(8).p(10).rounded(8).bg(t.surface).border_1().border_color(t.accent)
      .child(div().text_size(11).font_semibold().text_color(t.muted).child((f.mode === "add" ? T.add : `${T.rename}: ${this.label(f.target)}`).toUpperCase()))
      .child(Input.new(this.input).h(30).px(8).rounded(6).border_1().border_color(f.error ? RED : t.input).bg(t.background).text_size(12).text_color(t.foreground))
      .when(Boolean(f.error), (el) => el.child(div().text_size(10.5).text_color(RED).child(f.error)))
      .when(f.mode === "add", (el) => el.child(h_flex().id("aa-share").gap(7).items_start().cursor_pointer()
        .on_click((_e, cx) => this.broken || cx.spawn(async (cx) => { await this.save({ share: !this.cfg.share }); cx.notify(); }))
        .child(div().flex_none().mt(1).size(12).rounded(3).border_1().border_color(this.cfg.share ? t.accent : t.border)
          .bg(this.cfg.share ? t.accent : t.background).text_size(9).text_color(t.accent_foreground).flex().justify_center()
          .child(this.cfg.share ? "✓" : ""))
        .child(div().flex_1().text_size(10.5).text_color(t.muted).child(T.share))))
      .child(h_flex().gap(6).justify_end()
        .child(this.button(t, "aa-cancel", T.cancel, (cx) => { this.form = null; this.input.blur(); cx.notify(); }, false))
        .child(this.button(t, "aa-save", T.save, (cx) => this.submit(cx), true)));
  }

  render(cx) {
    const t = theme(), T = this.T();
    const list = this.status?.accounts ?? [];
    return v_flex().id("aa-board").size_full().min_h(0).bg(t.chrome).text_color(t.foreground)
      .child(h_flex().h(46).flex_none().px(14).gap(8).items_center()
        .child(div().flex_1().text_size(13).font_semibold().child(T.title))
        .child(this.button(t, "aa-add", T.add, (cx) => { this.startForm("add"); cx.notify(); }, false))
        .child(div().id("aa-quick").flex_none().px(8).py(3).rounded(5).text_size(11).cursor_pointer()
          .bg(t.accent).text_color(t.accent_foreground).hover((s) => s.opacity(0.85))
          .tooltip(`${T.newAgent} · ${this.label(this.cfg.defaultAccount)}`)
          .on_click(() => this.openAgent(this.cfg.defaultAccount)).child(T.newAgent))
        .child(div().id("aa-reload").text_size(12).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => this.refresh(cx)).child("↻")))
      .child(v_flex().id("aa-scroll").flex_1().min_h(0).overflow_y_scrollbar().px(10).pb(12).gap(8)
        .when(Boolean(this.broken), (el) => el.child(div().text_size(11.5).text_color(RED).child(T.badFile)))
        .when(Boolean(this.error), (el) => el.child(div().text_size(11.5).text_color(RED).child(this.error)))
        .when(Boolean(this.form), (el) => el.child(this.formCard(t)))
        .children(list.map((a) => this.accountCard(t, a)))
        .child(div().pt(4).text_size(10.5).text_color(t.dim).child(T.hint)));
  }
}
