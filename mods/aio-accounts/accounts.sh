#!/usr/bin/env bash
# Backend of the aio-accounts Herdr mod (part of AIO): several Claude Code accounts side by side.
# Each account is a CLAUDE_CONFIG_DIR folder (its own login, sessions, transcripts and settings).
# "default" is the normal ~/.claude. The list lives in <app home>/data/aio-accounts.json:
#   {"accounts":[{"name":"kantor","dir":"/Users/me/.claude-accounts/kantor"}], "defaultAccount":"default", "share":true}
#
#   accounts.sh dirs                    lines "name<TAB>dir" (default first); used by the other AIO mods
#   accounts.sh status                  JSON: per account login (email, org), live agents, plan limits
#   accounts.sh init <dir> [share]      create the folder; with share: reuse settings, CLAUDE.md, skills,
#                                       agents, commands, plugins and user MCP servers of the default account
set -uo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
command -v jq >/dev/null || { echo '{"error":"jq is not installed"}'; exit 0; }
APP="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
FILE="$APP/data/aio-accounts.json"
HC="$(command -v herdr-core || command -v hc || echo "$HOME/.local/bin/herdr-core")"
TMAP=""   # file: "pid<TAB>terminal<TAB>space / tab" for every terminal Herdr runs

cmd_dirs() {
  printf 'default\t%s\n' "$HOME/.claude"
  [ -f "$FILE" ] && jq -r '.accounts[]? | select(.name and .dir) | "\(.name)\t\(.dir)"' "$FILE" 2>/dev/null
}

account_json() {   # name dir
  local name=$1 dir=$2 cfg live=0 f pid rl list="" row
  if [ "$dir" = "$HOME/.claude" ]; then cfg="$HOME/.claude.json"; else cfg="$dir/.claude.json"; fi
  for f in "$dir"/sessions/*.json; do
    [ -f "$f" ] || continue
    pid=$(jq -r '.pid // empty' "$f" 2>/dev/null); [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null || continue
    [ "$(jq -r '.kind // ""' "$f")" = "interactive" ] || continue
    live=$((live + 1))
    row=$([ -n "$TMAP" ] && awk -F'\t' -v p="$pid" '$1 == p {print $2 "\t" $3; exit}' "$TMAP")
    list+=$(jq -cn --arg pid "$pid" --arg r "$row" --arg cwd "$(jq -r '.cwd // ""' "$f")" \
      '($r | split("\t")) as $x | {pid:($pid|tonumber), terminal:($x[0] // null), where:($x[1] // null), cwd:$cwd}')$'\n'
  done
  rl=null   # snapshots and the rules to read them come from aio-usage
  if ls "$dir"/statusline-cache/*.json >/dev/null 2>&1; then
    rl=$(jq -s -c --arg e "$(jq -r '.oauthAccount.emailAddress // empty' "$cfg" 2>/dev/null)" \
      -f "$APP/mods/aio-usage/limits.jq" "$dir"/statusline-cache/*.json 2>/dev/null || echo null)
  fi
  local acct=null
  [ -f "$cfg" ] && acct=$(jq -c '.oauthAccount // null | if . then {email: .emailAddress, org: .organizationName, billing: .billingType} else null end' "$cfg" 2>/dev/null || echo null)
  jq -cn --arg n "$name" --arg d "$dir" --argjson a "${acct:-null}" --argjson live "$live" --argjson rl "${rl:-null}" \
    --argjson list "$(printf '%s' "$list" | jq -s -c .)" \
    --argjson exists "$([ -d "$dir" ] && echo true || echo false)" \
    '{name:$n, dir:$d, exists:$exists, loggedIn:($a != null), email:$a.email, org:$a.org, billing:$a.billing, agents:$live, agentList:$list, rateLimits:$rl}'
}

terminal_map() {   # which Herdr terminal runs which pid
  [ -x "$HC" ] || return
  TMAP=$(mktemp); trap 'rm -f "$TMAP"' EXIT
  local t
  for t in $("$HC" ls --json 2>/dev/null | jq -r '.terminals[]?.address'); do
    "$HC" get "$t" --json 2>/dev/null \
      | jq -r 'select(.foreground.pid) | "\(.foreground.pid)\t\(.address)\t\(.labels.where // "")"'
  done > "$TMAP"
}

cmd_status() {
  terminal_map
  cmd_dirs | while IFS=$'\t' read -r n d; do account_json "$n" "$d"; done \
    | jq -s -c --argjson now "$(date +%s)" '{checked_at:$now, accounts:.}'
}

cmd_init() {
  local dir=$1 share=${2:-} src="$HOME/.claude" x
  mkdir -p "$dir" || { echo '{"error":"cannot create folder"}'; return; }
  if [ "$share" = "share" ]; then
    [ -f "$dir/settings.json" ] || { [ -f "$src/settings.json" ] && cp "$src/settings.json" "$dir/settings.json"; }
    for x in CLAUDE.md RTK.md skills agents commands plugins output-styles; do
      [ -e "$src/$x" ] && [ ! -e "$dir/$x" ] && ln -s "$src/$x" "$dir/$x"
    done
    # user-scope MCP servers (no login or history is copied)
    if [ ! -f "$dir/.claude.json" ] && [ -f "$HOME/.claude.json" ]; then
      jq '{mcpServers: (.mcpServers // {})}' "$HOME/.claude.json" > "$dir/.claude.json" 2>/dev/null
    fi
  fi
  jq -cn --arg d "$dir" '{ok:true, dir:$d}'
}

case "${1:-}" in
  dirs) cmd_dirs ;;
  status) cmd_status ;;
  init) shift; cmd_init "$@" ;;
  *) echo '{"error":"usage: accounts.sh dirs | status | init <dir> [share]"}' ;;
esac
