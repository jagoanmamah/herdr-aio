// List prices per million tokens (Claude API docs, 2026-11). Cache writes: 1.25x input (5 min), 2x (1 h).
const PRICE = {
  "claude-fable-5-2": [8, 40, 0.20], "claude-mythos-5-2": [8, 40, 0.20],
  "claude-fable-5-1": [10, 50, 0.25], "claude-mythos-5-1": [10, 50, 0.25],
  "claude-fable-5": [10, 50, 1.0], "claude-mythos-5": [10, 50, 1.0],
  "claude-opus-5-5": [4, 20, 0.20], "claude-opus-5": [5, 25, 0.50],
  "claude-opus-4-8": [5, 25, 0.50], "claude-opus-4-7": [5, 25, 0.50], "claude-opus-4-6": [5, 25, 0.50],
  "claude-sonnet-5-5": [2, 10, 0.10], "claude-sonnet-5": [2, 10, 0.20], "claude-sonnet-4-6": [3, 15, 0.30],
  "claude-haiku-5-5": [0.10, 0.50, 0.01], "claude-haiku-4-5": [1, 5, 0.10],
};
// A date or other suffix still matches ("claude-haiku-4-5-20251001"); another version number does not, so a model
// newer than this list has no price instead of a wrong one.
export const priceOf = (model) => {
  if (!model) return null;
  const key = Object.keys(PRICE).sort((a, b) => b.length - a.length)
    .find((k) => model.startsWith(k) && !/^(\d|-\d{1,2}(?!\d))/.test(model.slice(k.length)));
  return key ? PRICE[key] : null;
};
