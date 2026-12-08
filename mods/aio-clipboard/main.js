// AIO clipboard for Herdr: a history of what you copied (text), newest first. Click an entry to copy it
// again, "Paste" to put it straight into the terminal you were last in, pin the ones you need often.
// Kept in the shared value "aio.clip" (Herdr persists it): pinned entries + the last 100. Text only.
// Herdr stops panel tabs that aren't shown, so the aio-update sidebar card watches the clipboard as well.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, theme, shared, setShared, checking, focused } from "herdr";

const POLL = 1000;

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

const TEXT = {
  en: {
    title: "Clipboard", search: "Search…", clear: "Clear", sure: "Sure?", pause: "Pause", resume: "Resume",
    paused: "Paused: new copies are not saved.", empty: "Copy some text and it shows up here.",
    noMatch: "Nothing matches.", pinned: "PINNED", recent: "RECENT", copied: "Copied", pasted: "Pasted",
    paste: "Paste", pasteTip: (t) => t ? `Paste into ${t}` : "Paste into the last terminal",
    pin: "Pin", unpin: "Unpin", del: "Remove", chars: (n) => `${n} chars`, lines: (n) => `${n} lines`,
    ago: (s) => s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`,
    hint: "Click an entry to copy it. Paste puts it into the terminal you were last in. Clear keeps pinned entries.",
  },
  id: {
    title: "Clipboard", search: "Cari…", clear: "Bersihkan", sure: "Yakin?", pause: "Jeda", resume: "Lanjut",
    paused: "Dijeda: salinan baru tidak disimpan.", empty: "Salin teks apa saja, nanti muncul di sini.",
    noMatch: "Tidak ada yang cocok.", pinned: "DISEMATKAN", recent: "TERBARU", copied: "Disalin", pasted: "Ditempel",
    paste: "Tempel", pasteTip: (t) => t ? `Tempel ke ${t}` : "Tempel ke terminal terakhir",
    pin: "Sematkan", unpin: "Lepas", del: "Hapus", chars: (n) => `${n} karakter`, lines: (n) => `${n} baris`,
    ago: (s) => s < 60 ? "barusan" : s < 3600 ? `${Math.floor(s / 60)} mnt lalu` : s < 86400 ? `${Math.floor(s / 3600)} jam lalu` : `${Math.floor(s / 86400)} hr lalu`,
    hint: "Klik entri untuk menyalin. Tempel memasukkannya ke terminal terakhir yang Anda pakai. Bersihkan tidak menghapus yang disematkan.",
  },
};

export default class AioClipboard extends View {
  init(_props, cx) {
    this.hover = null;
    this.flash = null;        // {key, label, until}
    this.confirmClear = false;
    this.search = InputState.new({ placeholder: TEXT.en.search });
    this.search.on("change", (_e, cx) => cx.notify());
    if (checking()) return;
    cx.timer.every(POLL, (cx) => {
      clipWatch(cx);
      if (this.flash && Date.now() > this.flash.until) { this.flash = null; cx.notify(); }
    });
  }

  T() { const l = shared("aio.lang") ?? "en"; return TEXT[l] ?? TEXT.en; }
  state() { return shared("aio.clip") ?? { items: [], paused: false }; }
  setItems(items) { setShared("aio.clip", { ...this.state(), items }); }

  copy(cx, item, key) {
    setShared("aio.clip.last", item.text);
    cx.write_to_clipboard(item.text);
    this.setItems(clipAdd(this.state().items ?? [], item.text));
    this.flash = { key, label: this.T().copied, until: Date.now() + 1200 };
    cx.notify();
  }

  paste(cx, item, key) {
    this.copy(cx, item, key);
    const term = shared("aio.clip.term");
    if (term) run("pane.focus", { terminal: term });
    run("terminal.paste", {});
    this.flash = { key, label: this.T().pasted, until: Date.now() + 1200 };
    cx.notify();
  }

  togglePin(cx, item) { this.setItems(this.state().items.map((x) => x.text === item.text ? { ...x, pinned: !x.pinned } : x)); cx.notify(); }
  remove(cx, item) { this.setItems(this.state().items.filter((x) => x.text !== item.text)); cx.notify(); }
  clear(cx) {
    if (!this.confirmClear) { this.confirmClear = true; cx.notify(); return; }
    this.confirmClear = false;
    this.setItems(this.state().items.filter((x) => x.pinned)); cx.notify();
  }
  togglePause(cx) { setShared("aio.clip", { ...this.state(), paused: !this.state().paused }); cx.notify(); }

  link(t, id, label, onClick, tip) {
    let el = div().id(id).flex_none().px(5).py(1).rounded(4).text_size(10.5).text_color(t.muted).cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }).child(label);
    if (tip) el = el.tooltip(tip);
    return el;
  }

  row(t, item, i) {
    const T = this.T(), key = `${item.at}-${i}`, hovered = this.hover === key;
    const lines = item.text.split("\n").length;
    const preview = item.text.trim().replace(/\s*\n\s*/g, " ⏎ ").slice(0, 300);
    const secs = Math.max(0, Math.floor((Date.now() - item.at) / 1000));
    const meta = [T.ago(secs), lines > 1 ? T.lines(lines) : T.chars(item.text.length)].join(" · ");
    const flash = this.flash?.key === key ? this.flash.label : null;
    return v_flex().id(`cb-${key}`).gap(3).px(9).py(6).rounded(6).cursor_pointer()
      .bg(hovered ? t.hover : t.surface).border_1().border_color(item.pinned ? t.accent : t.border)
      .on_hover((h, cx) => { this.hover = h ? key : (this.hover === key ? null : this.hover); cx.notify(); })
      .on_click((_e, cx) => this.copy(cx, item, key))
      .tooltip(item.text.length > 600 ? item.text.slice(0, 600) + "…" : item.text)
      .child(div().text_size(11.5).text_color(t.foreground).truncate().child(preview))
      .child(h_flex().gap(4).items_center().h(18)
        .child(div().flex_1().min_w(0).truncate().text_size(10).text_color(flash ? "#22c55e" : t.dim).child(flash ?? meta))
        .when(hovered, (el) => el
          .child(this.link(t, `cb-p-${key}`, T.paste, (cx) => this.paste(cx, item, key), T.pasteTip(shared("aio.clip.term"))))
          .child(this.link(t, `cb-pin-${key}`, item.pinned ? T.unpin : T.pin, (cx) => this.togglePin(cx, item)))
          .child(this.link(t, `cb-x-${key}`, "×", (cx) => this.remove(cx, item), T.del))));
  }

  render(cx) {
    const t = theme(), T = this.T();
    const q = this.search.value().trim().toLowerCase();
    const st = this.state(), items = st.items ?? [];
    const shown = items.filter((x) => !q || x.text.toLowerCase().includes(q));
    const pinned = shown.filter((x) => x.pinned), recent = shown.filter((x) => !x.pinned);
    const label = (s) => div().pt(4).text_size(10).font_semibold().text_color(t.dim).child(s);
    let list = v_flex().gap(5);
    if (pinned.length) { list = list.child(label(T.pinned)); pinned.forEach((x, i) => { list = list.child(this.row(t, x, `p${i}`)); }); }
    if (recent.length) { if (pinned.length) list = list.child(label(T.recent)); recent.forEach((x, i) => { list = list.child(this.row(t, x, `r${i}`)); }); }
    const empty = items.length === 0 ? T.empty : shown.length === 0 ? T.noMatch : null;
    return v_flex().id("aio-clipboard").size_full().bg(t.background).p(10).gap(8).overflow_y_scroll()
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().text_size(14).font_semibold().text_color(t.foreground).child(T.title))
        .child(this.link(t, "cb-pause", st.paused ? T.resume : T.pause, (cx) => this.togglePause(cx)))
        .child(this.link(t, "cb-clear", this.confirmClear ? T.sure : T.clear, (cx) => this.clear(cx))))
      .child(Input.new(this.search).h(28).px(8).rounded(6).border_1().border_color(t.input).bg(t.surface).text_size(12).text_color(t.foreground))
      .when(Boolean(st.paused), (el) => el.child(div().text_size(10.5).text_color("#facc15").child(T.paused)))
      .when(Boolean(empty), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.dim).child(empty)))
      .child(list)
      .child(div().pt(4).text_size(10.5).text_color(t.dim).child(T.hint));
  }
}
