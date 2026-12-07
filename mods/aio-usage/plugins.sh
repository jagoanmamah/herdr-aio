#!/usr/bin/env bash
# Claude Code plugins as `claude plugin list --json` reports them (installed + built-in), run in a folder
# so project-scoped plugins show too. Only ids, names, versions and state are passed on.
#   plugins.sh [folder]
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
command -v jq >/dev/null || { echo '{"error":"jq is not installed"}'; exit 0; }
CLAUDE="$(command -v claude || echo "$HOME/.local/bin/claude")"
cd "${1:-$HOME}" 2>/dev/null || cd "$HOME"
"$CLAUDE" plugin list --json 2>/dev/null | jq -c --argjson now "$(date +%s)" '{checked_at: $now, plugins: map({
  id, name: (.displayName // (.id | split("@")[0])), source: (.id | split("@")[1] // ""),
  builtin: (.id | endswith("@builtin")), version: (if .version == "unknown" then null else .version end),
  enabled, scope, summary: (.summary // null), locked: (.lock != null)})}' || echo '{"error":"claude plugin list failed"}'
