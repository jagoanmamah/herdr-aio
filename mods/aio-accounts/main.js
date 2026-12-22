// AIO accounts for Herdr: several Claude Code accounts side by side, each one a CLAUDE_CONFIG_DIR folder, the same
// for Codex (CODEX_HOME folders, kept under "codex" in the list), and Antigravity's single login.
// Add / rename / remove accounts here (saved in <app home>/data/aio-accounts.json), log in, see each
// account's plan limits and agents, and open a new agent with any account. Data: accounts.sh.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, run, theme, appHome, home, shared, checking, window, layout, focused, spaces, panes, readTextFile, writeTextFile, setShared } from "herdr";
import { planTab } from "./tab-names.js";

const NAME = "aio-accounts";
const PROVIDERS = [["claude", "Claude"], ["codex", "Codex"], ["agy", "Antigravity"]];
const INSTALL = { codex: "npm install -g @openai/codex", agy: "curl -fsSL https://antigravity.google/cli/install.sh | bash" };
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
    title: "Agent accounts", asOf: (m) => `limits as of ${m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`} ago`, notInstalled: (n) => `${n} is not installed on this Mac. Run this in a terminal:`, copy: "Copy command", copied: "Copied ✓", add: "+ Account",
    cxMain: "main (~/.codex)", cxShare: "Reuse config, AGENTS.md, prompts and skills of the main Codex account",
    agLogin: "The login shows after its first start with the statusLine.", agOther: "Antigravity has another statusLine; AIO leaves it alone, so status and quota stay unknown.",
    agConnect: "Connect", agNeed: "Status, quota and restart need a statusLine.", agOne: "Antigravity keeps one login on this Mac.", newAgent: "+ Agent", login: "Log in", notLogged: "not logged in",
    agents: (n) => `${n} agent${n === 1 ? "" : "s"}`, outside: "outside Herdr", def: "default", makeDefault: "Make default", rename: "Rename",
    remove: "Remove", sure: "Sure?", sureLive: (n) => `Sure? ${n} agent${n === 1 ? "" : "s"} still running`, save: "Save", cancel: "Cancel", namePh: "account name, e.g. work",
    share: "Reuse settings, MCP, plugins, skills and CLAUDE.md of the main account",
    badName: "Use letters, numbers, - or _ (max 24).", notSaved: (e) => `Not saved: ${e}`, badFile: "data/aio-accounts.json can't be read. Repair or delete it and restart Herdr; until then nothing is saved.", taken: "That name is already used.",
    noLimits: "limits shown after its first reply", h5: "5h", d7: "7d",
    hint: "Each account is its own login. New agents open with the default account; use + Agent on an account for another one. Removing an account only takes it off this list; its folder stays.",
    main: "main (~/.claude)",
  },
  id: {
    title: "Akun agent", asOf: (m) => `kuota per ${m < 60 ? `${m} menit` : m < 1440 ? `${Math.floor(m / 60)} jam` : `${Math.floor(m / 1440)} hari`} lalu`, notInstalled: (n) => `${n} belum terpasang di Mac ini. Jalankan ini di terminal:`, copy: "Salin perintah", copied: "Tersalin ✓", add: "+ Akun",
    cxMain: "utama (~/.codex)", cxShare: "Pakai config, AGENTS.md, prompt dan skill dari akun Codex utama",
    agLogin: "Login tampil setelah dibuka pertama kali dengan statusLine.", agOther: "Antigravity memakai statusLine lain; AIO tidak mengubahnya, jadi status dan kuota tidak diketahui.",
    agConnect: "Sambungkan", agNeed: "Status, kuota dan restart butuh statusLine.", agOne: "Antigravity hanya menyimpan satu login di Mac ini.", newAgent: "+ Agent", login: "Login", notLogged: "belum login",
    agents: (n) => `${n} agent`, outside: "di luar Herdr", def: "bawaan", makeDefault: "Jadikan bawaan", rename: "Ganti nama",
    remove: "Hapus", sure: "Yakin?", sureLive: (n) => `Yakin? ${n} agent masih berjalan`, save: "Simpan", cancel: "Batal", namePh: "nama akun, mis. kantor",
    share: "Pakai setelan, MCP, plugin, skill dan CLAUDE.md dari akun utama",
    badName: "Pakai huruf, angka, - atau _ (maks 24).", notSaved: (e) => `Tidak tersimpan: ${e}`, badFile: "data/aio-accounts.json tidak bisa dibaca. Perbaiki atau hapus lalu buka ulang Herdr; sebelum itu tidak ada yang disimpan.", taken: "Nama itu sudah dipakai.",
    noLimits: "kuota tampil setelah balasan pertama", h5: "5j", d7: "7h",
    hint: "Tiap akun punya login sendiri. Agent baru memakai akun bawaan; pakai + Agent di akun lain untuk akun itu. Hapus hanya mengeluarkan akun dari daftar; foldernya tetap ada.",
    main: "utama (~/.claude)",
  },
};

export default class AioAccounts extends View {
  init(_props, cx) {
    this.cfg = { accounts: [], defaultAccount: "default", share: true };
    this.cfgText = null;
    this.status = null;
    this.prov = "claude";      // shown provider
    this.form = null;          // { mode: "add" | "rename", target, error }
    this.saveError = null;     // why the last change could not be saved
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

  // the list of one kind: Claude's fields sit at the top of the file (as before Codex was added), Codex's under "codex"
  conf(kind) { return kind === "codex" ? { accounts: [], defaultAccount: "default", ...(this.cfg.codex ?? {}) } : this.cfg; }
  saveKind(kind, patch) { return this.save(kind === "codex" ? { codex: { ...this.conf("codex"), ...patch } } : patch); }

  // shown name: the main account (~/.claude, ~/.codex) keeps the id "default" but can carry a name of your own
  label(name, kind = "claude") { return name === "default" ? (this.conf(kind).mainName || "default") : name; }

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

  // save a change made with a click: a failure is shown, not swallowed
  change(cx, save) {
    if (this.broken) return;   // the banner says why
    cx.spawn(async (cx) => {
      try { await save(); this.saveError = null; }
      catch (e) { this.saveError = String(e?.message ?? e); }
      cx.notify();
    });
  }

  dirOf(name, kind = "claude") {
    if (name === "default") return `${home()}/.${kind}`;
    return this.conf(kind).accounts.find((a) => a.name === name)?.dir ?? null;
  }

  // A new tab running the agent with that account, in the folder you are working in.
  openAgent(name, label, kind = "claude") {
    const dir = this.dirOf(name, kind);
    const folder = focused()?.cwd || spaces().find((s) => s.active)?.folder || home();
    const cmd = kind === "claude" ? ["claude"] : (this.status?.[kind]?.argv ?? [kind]);
    const env = kind === "codex" ? `CODEX_HOME=${dir}` : `CLAUDE_CONFIG_DIR=${dir}`;
    const argv = kind === "agy" || name === "default" ? cmd : ["env", env, ...cmd];
    run("tab.new", { name: label ?? (kind === "agy" ? "antigravity" : `${kind} · ${this.label(name, kind)}`), folder, argv });
  }

  startForm(mode, target, kind = "claude") {
    this.form = { mode, target, kind, error: null };
    this.input.set_value(mode === "rename" ? this.label(target, kind) : "");
    this.input.focus();
  }

  submit(cx) {
    const T = this.T(), f = this.form;
    if (!f) return;
    const kind = f.kind, conf = this.conf(kind);
    const name = this.input.value().trim();
    if (!/^[A-Za-z0-9_-]{1,24}$/.test(name)) { f.error = T.badName; cx.notify(); return; }
    const main = f.mode === "rename" && f.target === "default";
    const used = (!main && (name === "default" || name === conf.mainName))
      || conf.accounts.some((a) => a.name === name && a.name !== f.target);
    if (used) { f.error = T.taken; cx.notify(); return; }
    cx.spawn(async (cx) => { try {
      if (f.mode === "add") {
        const dir = `${home()}/.${kind}-accounts/${name}`;
        const r = await exec(script(), [kind === "codex" ? "codex-init" : "init", dir, ...(this.cfg.share ? ["share"] : [])], { timeout: 30000 });
        let out = null; try { out = JSON.parse(r.stdout); } catch (_e) { /* no answer: failed */ }
        if (!out?.ok) throw new Error(out?.error ?? (r.stderr?.trim() || "init failed"));
        await this.saveKind(kind, { accounts: [...conf.accounts, { name, dir }] });
        // Claude: log in there with /login. Codex asks for the login by itself.
        this.openAgent(name, kind === "claude" ? `login · ${name}` : undefined, kind);
      } else if (main) {
        await this.saveKind(kind, { mainName: name === "default" ? null : name });
      } else {
        const accounts = conf.accounts.map((a) => (a.name === f.target ? { ...a, name } : a));
        const defaultAccount = conf.defaultAccount === f.target ? name : conf.defaultAccount;
        await this.saveKind(kind, { accounts, defaultAccount });
      }
      this.form = null;
      this.input.blur();
      this.refresh(cx);
    } catch (e) { f.error = String(e?.message ?? e); }
      cx.notify();
    });
  }

  remove(cx, name, kind) {
    const key = `${kind}/${name}`;
    if (this.confirm !== key) {
      this.confirm = key;
      const at = this.confirmAt = Date.now();   // a click much later must not remove
      cx.timer.after(CONFIRM_MS, (cx) => { if (this.confirmAt === at) { this.confirm = null; cx.notify(); } });
      cx.notify(); return;
    }
    this.confirm = null;
    cx.notify();
    const conf = this.conf(kind);
    this.change(cx, async () => {
      await this.saveKind(kind, {
        accounts: conf.accounts.filter((a) => a.name !== name),
        defaultAccount: conf.defaultAccount === name ? "default" : conf.defaultAccount,
      });
      this.refresh(cx);
    });
  }

  setDefault(cx, name, kind) { this.change(cx, () => this.saveKind(kind, { defaultAccount: name })); }

  // adds AIO's statusLine to Antigravity's settings (accounts.sh keeps any other one)
  connectAgy(cx) {
    cx.spawn(async (cx) => {
      try {
        const out = JSON.parse((await exec(script(), ["agy-setup"], { timeout: 15000 })).stdout);
        this.agyError = out.error ?? null;
      } catch (e) { this.agyError = String(e?.message ?? e); }
      this.refresh(cx);
      cx.notify();
    });
  }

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

  accountCard(t, a, kind = "claude") {
    const T = this.T(), isDefault = this.conf(kind).defaultAccount === a.name, main = a.name === "default";
    const key = `${kind}/${a.name}`, hovered = this.hover === key, rl = a.rateLimits;
    const mins = rl?.limits_at ? Math.floor((Date.now() / 1000 - rl.limits_at) / 60) : 0;   // idle accounts keep old numbers
    const who = a.loggedIn ? [a.email, a.org].filter(Boolean).join(" · ") : T.notLogged;
    return v_flex().id(`aa-${kind}-${a.name}`).gap(6).p(10).rounded(8).bg(t.surface).border_1()
      .border_color(isDefault ? t.accent : t.border)
      .on_hover((h, cx) => { this.hover = h ? key : (this.hover === key ? null : this.hover); cx.notify(); })
      .child(h_flex().gap(7).items_center()
        .child(div().flex_none().size(7).rounded(4).bg(a.loggedIn ? GREEN : t.dim))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(this.label(a.name, kind)))
        .when(isDefault, (el) => el.child(div().flex_none().px(5).rounded(4).bg(t.hover).text_size(9.5).text_color(t.muted).child(T.def.toUpperCase())))
        .child(a.loggedIn
          ? this.button(t, `aa-new-${kind}-${a.name}`, T.newAgent, () => this.openAgent(a.name, undefined, kind), false)
          : this.button(t, `aa-login-${kind}-${a.name}`, T.login, () => this.openAgent(a.name, kind === "claude" ? `login · ${this.label(a.name)}` : undefined, kind), true)))
      .child(div().text_size(10.5).text_color(a.loggedIn ? t.muted : YELLOW).truncate().tooltip(main ? (kind === "codex" ? T.cxMain : T.main) : a.dir).child(who))
      .when(a.loggedIn, (el) => el.child(rl
        ? h_flex().gap(10).child(this.bar(t, T.h5, rl.five_hour)).child(this.bar(t, T.d7, rl.seven_day))
        : div().text_size(10.5).text_color(t.dim).child(T.noLimits)))
      .child(h_flex().gap(10).items_center()
        .child(div().flex_1().text_size(10.5).text_color(t.dim).child(T.agents(a.agents) + (mins >= 10 && !hovered ? ` · ${T.asOf(mins)}` : "")))
        .when(hovered && !isDefault, (el) => el.child(this.link(t, `aa-def-${kind}-${a.name}`, T.makeDefault, (cx) => this.setDefault(cx, a.name, kind))))
        .when(hovered, (el) => el
          .child(this.link(t, `aa-ren-${kind}-${a.name}`, T.rename, (cx) => { this.startForm("rename", a.name, kind); cx.notify(); })))
        .when(hovered && !main, (el) => el
          .child(this.link(t, `aa-rm-${kind}-${a.name}`, this.confirm === key ? (a.agents > 0 ? T.sureLive(a.agents) : T.sure) : T.remove, (cx) => this.remove(cx, a.name, kind), this.confirm === key ? RED : null))))
      .when((a.agentList || []).length > 0, (el) => el.child(this.agentRows(t, a, kind)));
  }

  // the provider switch: always all three, so one that is not set up yet can be found; counts: {claude, codex, agy}
  providerTabs(t, counts) {
    return h_flex().id("aa-prov").flex_none().mx(10).mb(8).p(3).gap(3).rounded(8).bg(t.surface).border_1().border_color(t.border)
      .children(PROVIDERS.map(([kind, label]) => h_flex().id(`aa-prov-${kind}`).flex_1().min_w(0).py(4).gap(5).rounded(6).items_center().justify_center()
        .text_size(11.5).cursor_pointer()
        .when(this.prov === kind, (el) => el.bg(t.selected).text_color(t.foreground).font_semibold())
        .when(this.prov !== kind, (el) => el.text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)))
        .on_click((_e, cx) => { this.pickProvider(kind); cx.notify(); })
        .child(div().truncate().child(label))
        .when(counts[kind] > 0, (el) => el.child(div().flex_none().text_size(10).text_color(t.muted).child(`${counts[kind]}`)))));
  }

  pickProvider(kind) { this.prov = kind; this.copied = false; if (this.form) { this.form = null; this.input.blur(); } }

  // shown for a provider that is not installed; AIO only copies the command, you run it
  installCard(t, kind) {
    const T = this.T(), name = kind === "agy" ? "Antigravity CLI" : "Codex";
    return v_flex().id("aa-install").gap(8).p(10).rounded(8).bg(t.surface).border_1().border_color(t.border)
      .child(div().text_size(11.5).text_color(t.muted).child(T.notInstalled(name)))
      .child(div().p(8).rounded(6).bg(t.background).font_family("Menlo").text_size(10.5).text_color(t.foreground).child(INSTALL[kind]))
      .child(h_flex().justify_end().child(this.button(t, "aa-copy", this.copied ? T.copied : T.copy,
        (cx) => { cx.write_to_clipboard(INSTALL[kind]); this.copied = true; cx.notify(); }, true)));
  }

  agyCard(t, a) {
    const T = this.T(), who = [a.email, a.org].filter(Boolean).join(" · ");
    const note = this.agyError ?? (a.statusLine === "none" ? T.agNeed : a.statusLine === "other" ? T.agOther : who ? T.agOne : T.agLogin);
    return v_flex().id("aa-agy").gap(6).p(10).rounded(8).bg(t.surface).border_1().border_color(t.border)
      .child(h_flex().gap(7).items_center()
        .child(div().flex_none().size(7).rounded(4).bg(a.email ? GREEN : t.dim))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(who || "Antigravity"))
        .child(this.button(t, "aa-new-agy", T.newAgent, () => this.openAgent("default", undefined, "agy"), false)))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).text_size(10.5).text_color(this.agyError ? RED : t.dim).child(note))
        .when(a.statusLine === "none", (el) => el.child(this.button(t, "aa-agy-setup", T.agConnect, (cx) => this.connectAgy(cx), true))))
      .child(div().text_size(10.5).text_color(t.dim).child(T.agents(a.agents)))
      .when((a.agentList || []).length > 0, (el) => el.child(this.agentRows(t, { ...a, name: "default" }, "agy")));
  }

  // which agents run on this account: "space / tab", click to go there
  agentRows(t, a, kind) {
    const T = this.T();
    let list = v_flex().gap(1);
    for (const g of a.agentList) {
      const label = g.where || (g.terminal ? g.terminal : `${T.outside} · ${(g.cwd || "").split("/").pop()}`);
      let row = h_flex().id(`aa-ag-${kind}-${a.name}-${g.pid}`).gap(6).items_center().px(4).py(2).rounded(4)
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
      .child(div().text_size(11).font_semibold().text_color(t.muted).child((f.mode === "add" ? T.add : `${T.rename}: ${this.label(f.target, f.kind)}`).toUpperCase() + (f.kind === "codex" ? " · CODEX" : " · CLAUDE")))
      .child(Input.new(this.input).h(30).px(8).rounded(6).border_1().border_color(f.error ? RED : t.input).bg(t.background).text_size(12).text_color(t.foreground))
      .when(Boolean(f.error), (el) => el.child(div().text_size(10.5).text_color(RED).child(f.error)))
      .when(f.mode === "add", (el) => el.child(h_flex().id("aa-share").gap(7).items_start().cursor_pointer()
        .on_click((_e, cx) => this.change(cx, () => this.save({ share: !this.cfg.share })))
        .child(div().flex_none().mt(1).size(12).rounded(3).border_1().border_color(this.cfg.share ? t.accent : t.border)
          .bg(this.cfg.share ? t.accent : t.background).text_size(9).text_color(t.accent_foreground).flex().justify_center()
          .child(this.cfg.share ? "✓" : ""))
        .child(div().flex_1().text_size(10.5).text_color(t.muted).child(f.kind === "codex" ? T.cxShare : T.share))))
      .child(h_flex().gap(6).justify_end()
        .child(this.button(t, "aa-cancel", T.cancel, (cx) => { this.form = null; this.input.blur(); cx.notify(); }, false))
        .child(this.button(t, "aa-save", T.save, (cx) => this.submit(cx), true)));
  }

  render(cx) {
    const t = theme(), T = this.T();
    const st = this.status, prov = this.prov, ready = Boolean(prov === "claude" ? st : st?.[prov]);
    const list = (prov === "codex" ? st?.codex?.accounts : prov === "claude" ? st?.accounts : null) ?? [];
    const dflt = prov === "agy" ? "default" : this.conf(prov).defaultAccount;
    return v_flex().id("aa-board").size_full().min_h(0).bg(t.chrome).text_color(t.foreground)
      .child(h_flex().h(46).flex_none().px(14).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().child(T.title))
        // both act on the provider shown; Antigravity has one login, so nothing to add
        .when(ready && prov !== "agy", (el) => el.child(this.button(t, "aa-add", T.add, (cx) => { this.startForm("add", null, prov); cx.notify(); }, false)))
        .when(ready, (el) => el.child(div().id("aa-quick").flex_none().px(8).py(3).rounded(5).text_size(11).cursor_pointer()
          .bg(t.accent).text_color(t.accent_foreground).hover((s) => s.opacity(0.85))
          .tooltip([T.newAgent, PROVIDERS.find(([k]) => k === prov)[1], prov === "agy" ? null : this.label(dflt, prov)].filter(Boolean).join(" · "))
          .on_click(() => this.openAgent(dflt, undefined, prov)).child(T.newAgent)))
        .child(div().id("aa-reload").text_size(12).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => this.refresh(cx)).child("↻")))
      .child(this.providerTabs(t, { claude: st?.accounts?.length ?? 0, codex: st?.codex?.accounts?.length ?? 0, agy: st?.agy?.email ? 1 : 0 }))
      .child(v_flex().id("aa-scroll").flex_1().min_h(0).overflow_y_scrollbar().px(10).pb(12).gap(8)
        .when(Boolean(this.broken), (el) => el.child(div().text_size(11.5).text_color(RED).child(T.badFile)))
        .when(Boolean(this.saveError), (el) => el.child(div().text_size(11.5).text_color(RED).child(T.notSaved(this.saveError))))
        .when(Boolean(this.error), (el) => el.child(div().text_size(11.5).text_color(RED).child(this.error)))
        .when(this.form?.kind === prov, (el) => el.child(this.formCard(t)))
        .children(list.map((a) => this.accountCard(t, a, prov)))
        .when(prov === "agy" && ready, (el) => el.child(this.agyCard(t, st.agy)))
        .when(Boolean(st) && !ready, (el) => el.child(this.installCard(t, prov)))
        .when(ready && prov !== "agy", (el) => el.child(div().pt(4).text_size(10.5).text_color(t.dim).child(T.hint))));
  }
}
