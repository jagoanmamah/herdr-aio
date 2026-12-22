#!/usr/bin/env bash
# Antigravity CLI (agy) statusLine for AIO. agy pipes its state as JSON on stdin (documented at
# antigravity.google/docs/cli/statusline). Keeps one snapshot per running agy in
# ~/.gemini/antigravity-cli/statusline-cache/ and prints:  ctx 28% · quota 41%
# In ~/.gemini/antigravity-cli/settings.json (the Accounts tab can add it):
#   "statusLine": { "type": "command", "command": "bash ~/.config/herdr-app/mods/aio-usage/agy-statusline.sh" }
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
input=$(cat)
command -v jq >/dev/null || { echo "aio-usage: jq missing"; exit 0; }
dir="${AGY_CLI_HOME:-$HOME/.gemini/antigravity-cli}/statusline-cache"
# the agy process this belongs to: the first ancestor with that name
pid=""; p=$PPID
for _ in 1 2 3 4 5 6; do
  [ "${p:-0}" -gt 1 ] 2>/dev/null || break
  read -r up comm < <(ps -o ppid=,comm= -p "$p" 2>/dev/null)
  case "${comm##*/}" in agy|antigravity) pid=$p; break ;; esac
  p=$up
done
key="${pid:-${HC_TERMINAL_ID:-}}"
if [ -n "$key" ] && mkdir -p "$dir"; then
  tmp="$dir/.$key.$$"
  jq -c --arg pid "$pid" --arg t "${HC_TERMINAL_ID:-}" --argjson now "$(date +%s)" \
    '. + {pid: ($pid | tonumber? // null), terminal: ($t | select(. != "") // null), captured_at: $now}' \
    <<<"$input" > "$tmp" 2>/dev/null && mv -f "$tmp" "$dir/$key.json"
  rm -f "$tmp"
  find "$dir" -maxdepth 1 -name '*.json' -mtime +14 -delete 2>/dev/null
fi
jq -r '[(.context_window.used_percentage // empty | "ctx \(floor)%"),
  ([.quota // {} | .[] | select(.disabled != true) | .remaining_fraction | numbers] | if length > 0 then "quota \((1 - min) * 100 | floor)%" else empty end)]
  | join(" · ")' <<<"$input" 2>/dev/null
exit 0
