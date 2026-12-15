#!/usr/bin/env bash
# MCP servers as Claude Code sees them in a folder, with their health (claude mcp list).
#   mcp.sh [--config <account dir>] <folder>...  -> {"folders":[{"folder", "servers":[{"name","kind","state","detail"}]}], "checked_at"}
# kind: connector (claude.ai) | remote (HTTP/SSE) | local (stdio)
# state: connected | auth (needs authentication) | disabled | failed | unknown
# Only names are reported, never commands or URLs (they can carry paths or tokens).
set -uo pipefail
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
# which account: its CLAUDE_CONFIG_DIR, or none for ~/.claude (also when Herdr itself was started with one)
unset CLAUDE_CONFIG_DIR
if [ "${1:-}" = "--config" ]; then export CLAUDE_CONFIG_DIR="$2"; shift 2; fi
command -v jq >/dev/null || { echo '{"error":"jq is not installed"}'; exit 0; }
CLAUDE="$(command -v claude || echo "$HOME/.local/bin/claude")"

folders="[]"
for dir in "$@"; do
  [ -d "$dir" ] || continue
  list=$(cd "$dir" && "$CLAUDE" mcp list 2>/dev/null)
  servers=$(printf '%s\n' "$list" | jq -R -s -c '
    split("\n") | map(select(test(" - (✔|✓|!|⊘|✗|✘)")))
    | map(capture("^(?<name>[^:]+): (?<target>.*) - (?<status>[^-]+.*)$"))
    | map({
        name,
        kind: (if (.name | startswith("claude.ai ")) then "connector"
               elif (.target | test("\\((HTTP|SSE)\\)$")) then "remote" else "local" end),
        state: (.status | if test("Connected") then "connected"
                elif test("[Aa]uthenticat") then "auth"
                elif test("Disabled") then "disabled"
                elif test("Failed|✗|✘") then "failed" else "unknown" end),
        detail: (.status | sub("^[^A-Za-z]+"; ""))
      })
    | map(.name |= sub("^claude\\.ai "; ""))')
  folders=$(jq -c --argjson f "$folders" --arg d "$dir" --argjson s "${servers:-[]}" '$f + [{folder: $d, servers: $s}]' <<<'null')
done
jq -n --argjson f "$folders" --argjson now "$(date +%s)" '{checked_at: $now, folders: $f}'
