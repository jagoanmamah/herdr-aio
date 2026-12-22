// Which agents are about to have their conversation summarized by Claude Code. Pure, so tests/ can run it. Times in ms.
// Seen in 72 automatic summaries (Dec 2026, Claude Code 2.1.35x): 39 while working, at about 92% of the context, and
// 33 about 54 minutes after the last reply of an idle agent, all of them above 200k tokens.
export const FULL_AT = 80;             // percent
const FULL_AGAIN = 60;                 // below this it was summarized: warn again the next time
const IDLE_TOKENS = 200_000;
const MIN = 60 * 1000, IDLE_FROM = 44 * MIN, IDLE_TO = 54 * MIN;
const KEEP = 7 * 24 * 60 * MIN;

// list: [{id, pct, tokens, status, since}] (since: when its status last changed). warned: the value returned last time.
// -> {list: [{id, kind: "full" | "idle"}], warned}
export function contextWarnings(list, warned, now) {
  const next = Object.fromEntries(Object.entries(warned ?? {}).filter(([, x]) => now - x.at < KEEP));
  const out = [];
  for (const a of list) {
    const was = next[a.id] ?? {}, rest = a.since ? now - a.since : 0;
    const idle = ["idle", "done"].includes(a.status) && a.tokens >= IDLE_TOKENS && rest >= IDLE_FROM && rest < IDLE_TO && was.idle !== a.since;
    const full = a.pct >= FULL_AT && !was.full;
    // one message is enough: the idle one says it happens within minutes
    if (idle || full) out.push({ id: a.id, kind: idle ? "idle" : "full" });
    const state = { full: a.pct >= FULL_AT || (Boolean(was.full) && a.pct >= FULL_AGAIN), idle: idle ? a.since : was.idle ?? null };
    if (state.full || state.idle) next[a.id] = { ...state, at: idle || full ? now : was.at ?? now };
    else delete next[a.id];
  }
  return { list: out, warned: next };
}
