// A tab strip for a layout stack: props { stack: "<stack id>", tabs: [{ id: "<child id>", label }] }.
// Clicking a tab runs layout.select; the active one is read from the live layout.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, theme, layout, props } from "herdr";

function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const c of node.children ?? []) { const f = findNode(c, id); if (f) return f; }
  return null;
}

export default class PanelTabs extends View {
  init() { this.picked = null; }

  render(cx) {
    const t = theme(), { stack, tabs = [] } = props() ?? {};
    const active = findNode(layout(), stack)?.active ?? this.picked ?? tabs[0]?.id;
    return h_flex().id("pt-strip").size_full().px(8).gap(4).items_center().bg(t.chrome)
      .border_b_1().border_color(t.border)
      .children(tabs.map((x) => div().id(`pt-${x.id}`).flex_1().py(4).rounded(6).text_size(12)
        .flex().justify_center().cursor_pointer()
        .when(x.id === active, (el) => el.bg(t.selected).text_color(t.foreground).font_semibold())
        .when(x.id !== active, (el) => el.text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)))
        .on_click((_e, cx) => { this.picked = x.id; run("layout.select", { stack, child: x.id }); cx.notify(); })
        .child(x.label)));
  }
}
