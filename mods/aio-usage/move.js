// What a move of an agent to another account does next. Pure, so tests/ can run it. Times are in ms.
// move: {terminal, agent, account, phase: sure | busy | wait | error, since, error}
export const MOVE_WAIT_MS = 30 * 60 * 1000;   // a tab that opens hours after the click would only surprise

// after one try of `updater.sh move`: null when it is over, else the new state
export function afterTry(move, out, now) {
  if (out.ok) return null;
  if (!out.wait) return { ...move, phase: "error", error: out.error ?? "failed" };
  return now - move.since >= MOVE_WAIT_MS ? { ...move, phase: "error", error: "timeout" } : { ...move, phase: "wait" };
}
