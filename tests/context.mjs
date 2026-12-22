// When aio-usage warns that a conversation is about to be summarized. argv[2]: a folder with its *.js files.
import { load, is, done } from "./load.mjs";
const dir = process.argv[2], MIN = 60000, now = 1e12;
let agentList = [], out = {}, calls = [], kept = {}, last;
globalThis.H = { View: class {}, appHome: () => "/app", shared: (k) => (k === "aio.lang" ? "en" : kept[k]), setShared: (k, v) => { kept[k] = v; }, checking: () => true,
  agents: () => agentList, run() {}, notify: (x) => calls.push(x), exec: async () => ({ stdout: JSON.stringify(out) }) };
const Usage = await load(dir), { contextWarnings } = await import(`${dir}/context.js`);
const a = (x) => ({ id: "s", pct: 10, tokens: 40000, status: "working", since: now, ...x });
const kinds = (x, w, t = now) => contextWarnings([a(x)], w, t).list.map((y) => y.kind);

is("context warning: from 80%", [[], ["full"]], [kinds({ pct: 79 }), kinds({ pct: 80 })]);
let w = contextWarnings([a({ pct: 81 })], {}, now).warned;
is("context warning: once while it stays full", [], kinds({ pct: 88 }, w));
w = contextWarnings([a({ pct: 0, tokens: 0 })], w, now).warned;
is("context warning: again after it was summarized", ["full"], kinds({ pct: 80 }, w));
w = contextWarnings([], contextWarnings([a({ pct: 81 })], {}, now).warned, now).warned;
is("context warning: an agent missing for a moment is not warned twice", [], kinds({ pct: 82 }, w));
const idle = (min, x) => kinds({ pct: 55, tokens: 220000, status: "idle", since: now - min * MIN, ...x });
is("idle warning: only in the minutes before it happens", [[], ["idle"], []], [idle(43), idle(45), idle(55)]);
is("idle warning: not for a small or working one", [[], []], [idle(45, { tokens: 190000 }), idle(45, { status: "working" })]);
is("idle warning: one message, not two", ["idle"], idle(45, { pct: 90 }));
w = contextWarnings([a({ pct: 55, tokens: 220000, status: "done", since: now - 45 * MIN })], {}, now).warned;
is("idle warning: once per reply", [[], ["idle"]], [kinds({ pct: 55, tokens: 220000, status: "idle", since: now - 45 * MIN }, w, now + MIN),
  kinds({ pct: 55, tokens: 220000, status: "idle", since: now + 10 * MIN }, w, now + 55 * MIN)]);

const u = new Usage(), cx = { notify() {}, spawn: (f) => { last = f(cx); } };
out = { now: now / 1000, accounts: [], codexAccounts: [], sessions: [{ sessionId: "s", terminal: "t1", pct: 84, tokens: 335000 }, { sessionId: "x", terminal: null, pct: 99, tokens: 390000 }] };
agentList = [{ address: "t1", status: "working", since: now, tab_name: "BSR 1" }];
u.checkQuota(cx); await last; u.checkQuota(cx); await last;
is("context toast: once, by name, and opens the agent", [["BSR 1: context 84% full", "pane.focus", "t1"]], calls.map((x) => [x.title, x.action.name, x.action.args.terminal]));
done();
