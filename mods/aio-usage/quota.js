// Which account still has plan quota, and when to warn. Pure, so tests/ can run it. Times are epoch seconds.
export const WARN_AT = 85;        // percent used
const FRESH = 10 * 60;            // warn only for an account that got a reply this recently

// percent used of a window: 0 once its reset has passed, null when unknown
export function used(w, now) {
  if (typeof w?.used_percentage !== "number") return null;
  return w.resets_at && w.resets_at <= now ? 0 : w.used_percentage;
}

// percent still free: the tighter of the two windows; null when nothing is known. Claude Code leaves the 5-hour
// window out when it is not running, so only the weekly one is required.
export function left(rl, now) {
  const week = used(rl?.seven_day, now);
  return week == null ? null : 100 - Math.max(week, used(rl.five_hour, now) ?? 0);
}

// The account to move to: most quota left, at least 15% and more than the current one. Two folders with the same
// login share one quota, so that login is never suggested.
export function best(accounts, current, now) {
  const here = left(current?.rateLimits, now) ?? -1;
  return accounts
    .filter((a) => a.name !== current?.name && a.email && a.email !== current?.email)
    .map((a) => ({ account: a, left: left(a.rateLimits, now) }))
    .filter((x) => x.left != null && x.left > 100 - WARN_AT && x.left > here)
    .sort((a, b) => b.left - a.left)[0] ?? null;
}

// Accounts in use that just went over WARN_AT, once per login and window until it resets.
// warned: {"<email>|<window>": resets_at} from the last call -> {list: [{account, window, pct, resets_at}], warned}
export function warnings(accounts, warned, now) {
  const next = Object.fromEntries(Object.entries(warned ?? {}).filter(([, at]) => at > now));
  const list = [];
  for (const a of accounts) {
    if (!a.email || !a.rateLimits || now - (a.rateLimits.limits_at ?? 0) > FRESH) continue;
    const over = ["five_hour", "seven_day"]
      .map((window) => ({ account: a, window, pct: used(a.rateLimits[window], now), resets_at: a.rateLimits[window]?.resets_at }))
      .filter((x) => x.pct >= WARN_AT && x.resets_at && !next[`${a.email}|${x.window}`]);
    for (const x of over) next[`${a.email}|${x.window}`] = x.resets_at;
    if (over.length) list.push(over.sort((x, y) => y.pct - x.pct)[0]);
  }
  return { list, warned: next };
}

// When best() finds nothing: the other account that is usable again first -> {account, at} or null
export function nextFree(accounts, current, now) {
  return accounts
    .filter((a) => a.name !== current?.name && a.email && a.email !== current?.email && left(a.rateLimits, now) != null)
    .map((a) => ({ account: a, at: Math.max(0, ...["five_hour", "seven_day"].map((k) => a.rateLimits[k])
      .filter((w) => used(w, now) >= WARN_AT).map((w) => w.resets_at ?? Infinity)) }))
    .filter((x) => x.at > now && x.at < Infinity)
    .sort((a, b) => a.at - b.at)[0] ?? null;
}

// What the context percentage is measured against. Claude Code counts it up to the point where it compacts, which can
// be far below the model's window: 84% at 335k means about 400k, not 1M. null: cannot be told from so small a number.
export function ctxLimit(pct, tokens, size) {
  if (pct == null || !tokens || Math.abs(tokens / size * 100 - pct) <= 2) return size;
  return pct >= 10 ? Math.round(tokens / pct * 100 / 1e4) * 1e4 : null;
}
