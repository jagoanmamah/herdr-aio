#!/usr/bin/env bash
# Claude Code statusLine for the aio-usage Herdr mod.
# Claude Code pipes the session's status JSON on stdin (context_window, cost, rate_limits, ...).
# This keeps a copy per session in ~/.claude/statusline-cache/<session_id>.json for the Herdr panel,
# and prints a short status line:  ctx 28% · $12.40 · 5h 23% · 7d 41%
# Add to ~/.claude/settings.json:
#   "statusLine": { "type": "command", "command": "bash ~/.config/herdr-app/mods/aio-usage/statusline.sh", "refreshInterval": 60 }
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
input=$(cat)
command -v jq >/dev/null || { echo "aio-usage: jq missing"; exit 0; }

dir="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/statusline-cache"   # per account (CLAUDE_CONFIG_DIR)
sid=$(jq -r '.session_id // empty' <<<"$input" 2>/dev/null)
if [ -n "$sid" ]; then
  mkdir -p "$dir"
  tmp="$dir/.$sid.$$"
  # which login wrote it: after /login with another account the old numbers must not be shown
  if [ -n "${CLAUDE_CONFIG_DIR:-}" ]; then cfg="$CLAUDE_CONFIG_DIR/.claude.json"; else cfg="$HOME/.claude.json"; fi
  email=$(jq -r '.oauthAccount.emailAddress // empty' "$cfg" 2>/dev/null)
  prev=$(jq -c . "$dir/$sid.json" 2>/dev/null); [ -n "$prev" ] || prev=null
  jq -c --argjson now "$(date +%s)" --arg e "$email" --argjson prev "$prev" -f "$(dirname "$0")/snapshot.jq" \
    <<<"$input" > "$tmp" 2>/dev/null && mv -f "$tmp" "$dir/$sid.json"
  rm -f "$tmp"
  # snapshots of sessions untouched for 14 days are dropped (a live session rewrites its own every refresh)
  stamp="$dir/.pruned"
  if [ ! -f "$stamp" ] || [ -n "$(find "$stamp" -mmin +1440 2>/dev/null)" ]; then
    touch "$stamp"; find "$dir" -maxdepth 1 -name '*.json' -mtime +14 -delete 2>/dev/null
  fi
fi

jq -r '
  def pct: if . == null then null else (. | floor | tostring) + "%" end;
  [
    (.context_window.used_percentage | pct | if . then "ctx " + . else empty end),
    (.cost.total_cost_usd | if . == null then empty else "$" + ((. * 100 | round) / 100 | tostring) end),
    (.rate_limits.five_hour.used_percentage | pct | if . then "5h " + . else empty end),
    (.rate_limits.seven_day.used_percentage | pct | if . then "7d " + . else empty end)
  ] | join(" · ")' <<<"$input" 2>/dev/null
