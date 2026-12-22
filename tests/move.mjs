// The clicks of "Move" in aio-usage/main.js, with stand-ins for Herdr. argv[2]: a folder with its *.js files.
import { readFileSync, writeFileSync } from "node:fs";
const dir = process.argv[2];
let src = readFileSync(`${dir}/main.js`, "utf8").replace(/^import [^;]*from "(gpui-kit|gpui-base|herdr)";$/gm, "");
src = `const { View, div, v_flex, h_flex, run, theme, appHome, home, agents, layout, shared, setShared, checking, window, notify, exec } = globalThis.H;\n` + src;
writeFileSync(`${dir}/main.test.mjs`, src.replace(/from "\.\/(\w+)\.js"/g, 'from "./$1.js"'));
writeFileSync(`${dir}/package.json`, '{"type":"module"}');

let focus = "t1", out = {}, gate = null, calls = [];
globalThis.H = { View: class {}, appHome: () => "/app", shared: () => "en", checking: () => true,
  agents: () => ["t1", "t2"].map((address) => ({ address, focused: address === focus, tab_name: `tab ${address}` })),
  run: (...a) => calls.push(a), notify: (x) => calls.push(["notify", x.title]),
  exec: async (file, args) => { calls.push([file.split("/").pop(), ...args]); if (args[0] === "move" && gate) await gate; return { stdout: JSON.stringify(out) }; } };
const Usage = (await import(`${dir}/main.test.mjs`)).default;
const { afterTry, MOVE_WAIT_MS } = await import(`${dir}/move.js`);

let last, timers = [];
const cx = { notify() {}, spawn: (f) => { last = f(cx); }, timer: { after: (_ms, f) => timers.push(f) } };
const fresh = () => { focus = "t1"; gate = null; calls = []; timers = []; const u = new Usage(); u.move = null; u.moving = false;
  u.data = { sessions: [{ terminal: "t1", sessionId: "s1" }, { terminal: "t2", sessionId: "s2" }], accounts: [] }; return u; };
const b = { name: "b", label: "B" }, c = { name: "c", label: "C" };
let fails = 0;
const is = (what, want, got) => { const ok = JSON.stringify(want) === JSON.stringify(got); if (!ok) fails++; console.log(ok ? `ok   ${what}` : `FAIL ${what}\n  want: ${JSON.stringify(want)}\n  got:  ${JSON.stringify(got)}`); };

let u = fresh(); out = { ok: true, file: "/f", folder: "/w", argv: ["claude"] };
u.clickMove(cx, b); is("move click: the first one only asks", ["sure", 0], [u.move.phase, calls.length]);
u.clickMove(cx, b); await last; is("move click: the second one moves and opens a tab", ["updater.sh", "tab.new", "notify", null], [...calls.map((x) => x[0]), u.move]);
u = fresh(); u.clickMove(cx, b); focus = "t2"; u.clickMove(cx, b); is("move click: another agent has to be confirmed again", ["sure", "t2", 0], [u.move.phase, u.move.terminal, calls.length]);
u = fresh(); u.clickMove(cx, b); timers[0](cx); is("move click: the question goes away by itself", null, u.move);
u = fresh(); out = { wait: "busy" }; u.clickMove(cx, b); u.clickMove(cx, b); await last; focus = "t2"; u.clickMove(cx, c);
is("move wait: keeps its own agent while you look at another", ["wait", "t1", "tab t1", "b", false], [u.move.phase, u.move.terminal, u.move.agent, u.move.account.name, u.canMove()]);
let open; gate = new Promise((r) => { open = r; }); out = { ok: true, file: "/f" }; calls = []; u.runMove(cx); u.move = null; open(); await last;
is("move cancel during a try: no tab, the copy is removed", ["updater.sh", "rm"], calls.map((x) => x[0]));
const w = { phase: "wait", since: 0 };
is("move wait: goes on before 30 minutes, then stops", ["wait", "timeout"], [afterTry(w, { wait: "busy" }, MOVE_WAIT_MS - 1).phase, afterTry(w, { wait: "busy" }, MOVE_WAIT_MS).error]);
process.exit(fails ? 1 : 0);
