#!/usr/bin/env bash
# Plan limits of one Codex account, from its newest session files.   codex-limits.sh <CODEX_HOME>
# Codex writes them with every reply, so an account that is not in use keeps the numbers of its last reply.
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
HERE="$(cd "$(dirname "$0")" && pwd)"
ls -t "$1"/sessions/*/*/*/rollout-*.jsonl 2>/dev/null | head -5 | while IFS= read -r f; do
  grep '"token_count"' "$f" 2>/dev/null | grep '"rate_limits":{' | tail -1
done | jq -s -c -f "$HERE/codex-limits.jq" 2>/dev/null || echo null
