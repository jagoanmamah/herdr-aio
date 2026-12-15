// AIO clipboard for Herdr: a list of texts you save yourself (nothing is added on its own). Type or paste a
// text in the box and Save; click an entry to copy it, "Paste" to put it straight into the terminal you were
// last in, pin the ones you need most, edit or remove them.
// Kept in the shared value "aio.clip" = {v: 2, items: [{text, at, pinned}]} (Herdr persists shared values).

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { run, theme, shared, setShared, checking, focused, terminals } from "herdr";

const MAX_LEN = 20000;
const CONFIRM_MS = 6000;

const TEXT = {
  en: {
    title: "Clipboard", search: "Search…", clear: "Clear", sure: "Sure?",
    placeholder: "Type or paste a text to keep…", save: "Save", update: "Update", cancel: "Cancel",
    fromClip: "+ From clipboard", fromClipTip: "Save what is on the clipboard now",
    nothing: "The clipboard holds no text.", tooLong: "Too long (max 20,000 characters).", exists: "Already in the list.",
    empty: "Nothing saved yet. Type or paste a text above and press Save.", noMatch: "Nothing matches.",
    pinned: "PINNED", others: "SAVED", copied: "Copied", pasted: "Pasted",
    noTerm: "That terminal is closed. The text is copied; paste it where you want.",
    paste: "Paste", pasteTip: (t) => t ? `Paste into ${t}` : "Paste into the last terminal",
    pin: "Pin", unpin: "Unpin", edit: "Edit", del: "Remove", chars: (n) => `${n} chars`, lines: (n) => `${n} lines`,
    hint: "Only what you save is listed. Click an entry to copy it; Paste puts it into the terminal you were last in. Clear keeps pinned entries.",
  },
  id: {
    title: "Clipboard", search: "Cari…", clear: "Bersihkan", sure: "Yakin?",
    placeholder: "Ketik atau tempel teks yang mau disimpan…", save: "Simpan", update: "Perbarui", cancel: "Batal",
    fromClip: "+ Dari clipboard", fromClipTip: "Simpan isi clipboard saat ini",
    nothing: "Clipboard tidak berisi teks.", tooLong: "Terlalu panjang (maks 20.000 karakter).", exists: "Sudah ada di daftar.",
    empty: "Belum ada yang disimpan. Ketik atau tempel teks di atas lalu Simpan.", noMatch: "Tidak ada yang cocok.",
    pinned: "DISEMATKAN", others: "TERSIMPAN", copied: "Disalin", pasted: "Ditempel",
    noTerm: "Terminal itu sudah ditutup. Teks sudah disalin; tempel di tempat yang Anda mau.",
    paste: "Tempel", pasteTip: (t) => t ? `Tempel ke ${t}` : "Tempel ke terminal terakhir",
    pin: "Sematkan", unpin: "Lepas", edit: "Ubah", del: "Hapus", chars: (n) => `${n} karakter`, lines: (n) => `${n} baris`,
    hint: "Hanya yang Anda simpan yang tampil. Klik entri untuk menyalin; Tempel memasukkannya ke terminal terakhir yang Anda pakai. Bersihkan tidak menghapus yang disematkan.",
  },
};

export default class AioClipboard extends View {
  init(_props, cx) {
    this.hover = null;
    this.flash = null;        // {key, label, until}
    this.error = null;
    this.editing = null;      // text of the entry being edited
    this.confirmClear = false;
    this.lastTerm = null;     // paste target: the terminal focused last
    const L = TEXT[shared("aio.lang") ?? "en"] ?? TEXT.en;
    this.search = InputState.new({ placeholder: L.search });
    this.search.on("change", (_e, cx) => cx.notify());
    this.box = TextareaState.new({ placeholder: L.placeholder });
    this.box.set_auto_grow(2, 8);
    this.box.on("change", (_e, cx) => { if (this.error) { this.error = null; cx.notify(); } });
    this.box.on("submit", (_e, cx) => this.submit(cx));
    if (checking()) return;
    // the first version recorded every copy on its own; those entries were never chosen, so start clean
    const st = shared("aio.clip");
    if (!st || st.v !== 2) setShared("aio.clip", { v: 2, items: [] });
    cx.timer.every(1000, (cx) => {
      const t = focused()?.terminal;
      if (t) this.lastTerm = t;
      if (this.flash && Date.now() > this.flash.until) { this.flash = null; cx.notify(); }
    });
  }

  T() { const l = shared("aio.lang") ?? "en"; return TEXT[l] ?? TEXT.en; }
  items() { return shared("aio.clip")?.items ?? []; }
  setItems(items) { setShared("aio.clip", { v: 2, items }); }

  // save the box (new entry, or the edited one)
  submit(cx) {
    const text = this.box.value();
    if (!text.trim()) return;
    if (this.store(cx, text, this.editing)) { this.box.set_value(""); this.editing = null; }
  }

  fromClipboard(cx) {
    const text = cx.read_from_clipboard();
    if (!text || !text.trim()) { this.error = this.T().nothing; cx.notify(); return; }
    this.store(cx, text, null);
  }

  store(cx, text, replacing) {
    const T = this.T(), items = this.items();
    if (text.length > MAX_LEN) { this.error = T.tooLong; cx.notify(); return false; }
    if (text !== replacing && items.some((x) => x.text === text)) { this.error = T.exists; cx.notify(); return false; }
    this.error = null;
    if (replacing != null) this.setItems(items.map((x) => x.text === replacing ? { ...x, text, at: Date.now() } : x));
    else this.setItems([{ text, at: Date.now(), pinned: false }, ...items]);
    cx.notify();
    return true;
  }

  copy(cx, item, key, label) {
    cx.write_to_clipboard(item.text);
    this.flash = { key, label: label ?? this.T().copied, until: Date.now() + 1200 };
    cx.notify();
  }

  paste(cx, item, key) {
    // terminal.paste goes to whatever has the focus, so only paste when the terminal we mean is still there
    const target = this.lastTerm ?? focused()?.terminal;
    if (!target || !terminals().some((x) => x.address === target && x.state === "live")) {
      this.lastTerm = null;
      this.copy(cx, item, key);
      this.error = this.T().noTerm;
      cx.notify(); return;
    }
    this.copy(cx, item, key, this.T().pasted);
    run("pane.focus", { terminal: target });
    run("terminal.paste", {});
  }

  edit(cx, item) { this.editing = item.text; this.box.set_value(item.text); this.box.focus(); cx.notify(); }
  cancelEdit(cx) { this.editing = null; this.box.set_value(""); this.error = null; cx.notify(); }
  togglePin(cx, item) { this.setItems(this.items().map((x) => x.text === item.text ? { ...x, pinned: !x.pinned } : x)); cx.notify(); }
  remove(cx, item) {
    if (this.editing === item.text) this.cancelEdit(cx);
    this.setItems(this.items().filter((x) => x.text !== item.text)); cx.notify();
  }
  clear(cx) {
    if (!this.confirmClear) {
      this.confirmClear = true;
      const at = this.confirmAt = Date.now();   // a click much later must not clear
      cx.timer.after(CONFIRM_MS, (cx) => { if (this.confirmAt === at) { this.confirmClear = false; cx.notify(); } });
      cx.notify(); return;
    }
    this.confirmClear = false;
    this.setItems(this.items().filter((x) => x.pinned)); cx.notify();
  }

  link(t, id, label, onClick, tip) {
    let el = div().id(id).flex_none().px(5).py(1).rounded(4).text_size(10.5).text_color(t.muted).cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }).child(label);
    if (tip) el = el.tooltip(tip);
    return el;
  }

  button(t, id, label, onClick, primary, tip) {
    let el = div().id(id).flex_none().px(9).py(3).rounded(5).text_size(11).cursor_pointer()
      .when(primary, (e) => e.bg(t.accent).text_color(t.accent_foreground))
      .when(!primary, (e) => e.border_1().border_color(t.border).text_color(t.muted))
      .hover((s) => s.opacity(0.85)).on_click((_e, cx) => onClick(cx)).child(label);
    if (tip) el = el.tooltip(tip);
    return el;
  }

  row(t, item, key) {
    const T = this.T(), hovered = this.hover === key, editing = this.editing === item.text;
    const lines = item.text.split("\n").length;
    const preview = item.text.trim().replace(/\s*\n\s*/g, " ⏎ ").slice(0, 300);
    const meta = lines > 1 ? T.lines(lines) : T.chars(item.text.length);
    const flash = this.flash?.key === key ? this.flash.label : null;
    return v_flex().id(`cb-${key}`).gap(3).px(9).py(6).rounded(6).cursor_pointer()
      .bg(hovered ? t.hover : t.surface).border_1().border_color(item.pinned || editing ? t.accent : t.border)
      .on_hover((h, cx) => { this.hover = h ? key : (this.hover === key ? null : this.hover); cx.notify(); })
      .on_click((_e, cx) => this.copy(cx, item, key))
      .tooltip(item.text.length > 600 ? item.text.slice(0, 600) + "…" : item.text)
      .child(div().text_size(11.5).text_color(t.foreground).truncate().child(preview))
      .child(h_flex().gap(3).items_center().h(18)
        .child(div().flex_1().min_w(0).truncate().text_size(10).text_color(flash ? "#22c55e" : t.dim).child(flash ?? meta))
        .when(hovered, (el) => el
          .child(this.link(t, `cb-p-${key}`, T.paste, (cx) => this.paste(cx, item, key), T.pasteTip(this.lastTerm)))
          .child(this.link(t, `cb-pin-${key}`, item.pinned ? T.unpin : T.pin, (cx) => this.togglePin(cx, item)))
          .child(this.link(t, `cb-e-${key}`, T.edit, (cx) => this.edit(cx, item)))
          .child(this.link(t, `cb-x-${key}`, "×", (cx) => this.remove(cx, item), T.del))));
  }

  render(cx) {
    const t = theme(), T = this.T(), items = this.items();
    const q = this.search.value().trim().toLowerCase();
    const shown = items.filter((x) => !q || x.text.toLowerCase().includes(q));
    const pinned = shown.filter((x) => x.pinned), others = shown.filter((x) => !x.pinned);
    const label = (s) => div().pt(4).text_size(10).font_semibold().text_color(t.dim).child(s);
    let list = v_flex().gap(5);
    // key from the entry itself, not its place in the list: hover and "Copied" stay on it while searching
    const keyOf = (x) => `${x.at}-${x.text.length}`;
    if (pinned.length) { list = list.child(label(T.pinned)); pinned.forEach((x) => { list = list.child(this.row(t, x, keyOf(x))); }); }
    if (others.length) { if (pinned.length) list = list.child(label(T.others)); others.forEach((x) => { list = list.child(this.row(t, x, keyOf(x))); }); }
    const empty = items.length === 0 ? T.empty : shown.length === 0 ? T.noMatch : null;
    return v_flex().id("aio-clipboard").size_full().bg(t.background).p(10).gap(8).overflow_y_scroll()
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().text_size(14).font_semibold().text_color(t.foreground).child(T.title))
        .when(items.some((x) => !x.pinned), (el) => el
          .child(this.link(t, "cb-clear", this.confirmClear ? T.sure : T.clear, (cx) => this.clear(cx)))))
      // the box: the only way something gets on the list
      .child(v_flex().gap(6).p(8).rounded(8).bg(t.surface).border_1().border_color(this.editing != null ? t.accent : t.border)
        .child(Textarea.new(this.box).w_full().px(6).py(4).rounded(5).border_1().border_color(this.error ? "#ef4444" : t.input)
          .bg(t.background).text_size(12).text_color(t.foreground))
        .when(Boolean(this.error), (el) => el.child(div().text_size(10.5).text_color("#ef4444").child(this.error)))
        .child(h_flex().gap(6).items_center()
          .child(this.editing != null
            ? this.button(t, "cb-cancel", T.cancel, (cx) => this.cancelEdit(cx), false)
            : this.button(t, "cb-fromclip", T.fromClip, (cx) => this.fromClipboard(cx), false, T.fromClipTip))
          .child(div().flex_1())
          .child(this.button(t, "cb-save", this.editing != null ? T.update : T.save, (cx) => this.submit(cx), true))))
      .when(items.length > 0, (el) => el.child(Input.new(this.search).h(28).px(8).rounded(6).border_1().border_color(t.input)
        .bg(t.surface).text_size(12).text_color(t.foreground)))
      .when(Boolean(empty), (el) => el.child(div().pt(4).text_size(11.5).text_color(t.dim).child(empty)))
      .child(list)
      .child(div().pt(4).text_size(10.5).text_color(t.dim).child(T.hint));
  }
}
