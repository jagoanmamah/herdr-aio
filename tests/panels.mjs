// aio-repos "Pull all" beside working agents, and aio-accounts when saving fails. argv: folders with their files.
import { load, is, done } from "./load.mjs";
let agentList = [], calls = [], saveFails = true, last;
globalThis.H = { View: class {}, appHome: () => "/app", home: () => "/h", shared: () => "en", checking: () => true, spaces: () => [],
  InputState: { new: () => ({ on() {} }) },
  agents: () => agentList.map(([address, status]) => ({ address, status })),
  terminals: () => agentList.map(([address, , cwd]) => ({ address, cwd })),
  exec: async (_f, args) => { calls.push(args); return { stdout: JSON.stringify({ repos: [], fetch: [], pull: args.slice(1).map((path) => ({ path, result: "uptodate" })) }) }; },
  readTextFile: async () => "{}", writeTextFile: async () => { if (saveFails) throw new Error("disk full"); } };
const cx = { notify() {}, spawn: (f) => { last = f(cx); }, timer: { after() {}, every() {} } };

const Repos = await load(process.argv[2]), r = new Repos();
r.init(null, cx); r.repos = ["/w/a", "/w/ab", "/w/c"];
agentList = [["t1", "working", "/w/a/src"], ["t2", "idle", "/w/c"], ["t3", "blocked", "/w"], ["m:t4", "working", "/w/c"]];
r.pullAll(cx); await last;
is("pull all: leaves out a repo an agent works in", [["sync", "/w/ab", "/w/c"]], calls);
is("pull all: and says so", { path: "/w/a", result: "skipped", reason: "agent working" }, r.pull.find((x) => x.path === "/w/a"));
is("pull all: counts agents working in a folder above", 1, r.agentsAbove());
calls = []; r.repos = ["/w/a"]; r.pullAll(cx); await last;
is("pull all: nothing left to pull runs nothing", [0, 1, null], [calls.length, r.pull.length, r.busy]);

const Accounts = await load(process.argv[3]), a = new Accounts();
a.init(null, cx); a.refresh = () => {}; a.cfg.accounts = [{ name: "x", dir: "/x" }];
a.setDefault(cx, "x", "claude"); await last;
is("accounts: a failed save is shown and changes nothing", ["disk full", "default"], [a.saveError, a.cfg.defaultAccount]);
a.confirm = "claude/x"; a.remove(cx, "x", "claude"); await last;
is("accounts: a failed remove keeps the account", ["disk full", 1], [a.saveError, a.cfg.accounts.length]);
saveFails = false; a.setDefault(cx, "x", "claude"); await last;
is("accounts: the message goes once saving works", [null, "x"], [a.saveError, a.cfg.defaultAccount]);
done();
