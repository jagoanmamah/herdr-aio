#!/usr/bin/env bash
# Backend of the aio-accounts Herdr mod (part of AIO): several Claude Code accounts side by side.
# Each account is a CLAUDE_CONFIG_DIR folder (its own login, sessions, transcripts and settings).
# "default" is the normal ~/.claude. The list lives in <app home>/data/aio-accounts.json:
#   {"accounts":[{"name":"kantor","dir":"/Users/me/.claude-accounts/kantor"}], "defaultAccount":"default", "share":true,
#    "codex":{"accounts":[{"name":"work","dir":"/Users/me/.codex-accounts/work"}], "defaultAccount":"default"}}
# Antigravity keeps one login in the system keychain, so it has one account only.
#
#   accounts.sh dirs                    lines "name<TAB>dir" (default first); used by the other AIO mods
#   accounts.sh status                  JSON: per account login (email, org), live agents, plan limits
#   accounts.sh codex-dirs              the same for Codex: each account is a CODEX_HOME folder, "default" is ~/.codex
#   accounts.sh codex-pids              lines "pid<TAB>name<TAB>dir" for every running Codex
#   accounts.sh codex-init <dir> [share]  create a Codex account folder; with share: config.toml, AGENTS.md, skills, ...
#   accounts.sh agy-setup               add AIO's statusLine to Antigravity's settings (never replaces another one)
#   accounts.sh init <dir> [share]      create the folder; with share: reuse settings, CLAUDE.md, skills,
#                                       agents, commands, plugins and user MCP servers of the default account
set -uo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
for d in "$HOME/.local/bin" "$HOME"/.nvm/versions/node/*/bin "$HOME"/.volta/bin "$HOME"/.local/share/fnm/aliases/default/bin "$HOME"/.bun/bin; do
  { [ -x "$d/codex" ] || [ -x "$d/agy" ]; } && PATH="$PATH:$d"
done
command -v jq >/dev/null || { echo '{"error":"jq is not installed"}'; exit 0; }
APP="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
FILE="$APP/data/aio-accounts.json"
HC="$(command -v herdr-core || command -v hc || echo "$HOME/.local/bin/herdr-core")"
AGY_HOME="$HOME/.gemini/antigravity-cli"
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

# ---------- Codex ----------
cmd_codex_dirs() {
  printf 'default\t%s\n' "$HOME/.codex"
  [ -f "$FILE" ] && jq -r '.codex.accounts[]? | select(.name and .dir) | "\(.name)\t\(.dir)"' "$FILE" 2>/dev/null
}
# The account of a running Codex is the folder it has files open in (its databases and session file).
cmd_codex_pids() {
  local pid files n d real
  for pid in $(pgrep -x codex 2>/dev/null); do
    files=$(lsof -p "$pid" -Fn 2>/dev/null | sed -n 's/^n//p')
    while IFS=$'\t' read -r n d; do
      real=$(cd "$d" 2>/dev/null && pwd -P) || continue   # lsof shows paths with links resolved
      case $'\n'"$files" in *$'\n'"$real/"*) printf '%s\t%s\t%s\n' "$pid" "$n" "$d"; break ;; esac
    done < <(cmd_codex_dirs)
  done
}
# email and plan from the login file; the tokens themselves are never printed
codex_login() {   # dir -> {loggedIn, email, org}
  if [ -f "$1/auth.json" ]; then
    jq -c 'def claims: split(".")[1] // "" | gsub("-";"+") | gsub("_";"/") | . + ("===="[0:((4 - length % 4) % 4)]) | (try (@base64d | fromjson) catch {});
      (.tokens.id_token // "" | if type == "string" then claims else {} end) as $c
      | {loggedIn: (.tokens != null or (.OPENAI_API_KEY // "") != ""), email: $c.email,
         org: ($c["https://api.openai.com/auth"].chatgpt_plan_type // (if .tokens == null then "API key" else null end))}' "$1/auth.json" 2>/dev/null \
      || echo '{"loggedIn":false}'
  elif [ -d "$1" ] && CODEX_HOME="$1" codex login status </dev/null >/dev/null 2>&1; then echo '{"loggedIn":true}'   # kept in the keychain
  else echo '{"loggedIn":false}'; fi
}
codex_json() {
  command -v codex >/dev/null || { echo null; return; }
  local pids n d pid x y row list rl args='["codex"]'
  codex --help 2>/dev/null | grep -q -- '--no-daemon' && args='["codex","--no-daemon"]'   # as Herdr starts it
  pids=$(cmd_codex_pids)
  cmd_codex_dirs | while IFS=$'\t' read -r n d; do
    list=""
    while IFS=$'\t' read -r pid x y; do
      [ "$x" = "$n" ] || continue
      # Herdr may know the npm wrapper (the parent) instead of codex itself
      row=$(awk -F'\t' -v p="$pid" -v q="$(ps -o ppid= -p "$pid" | tr -d ' ')" '$1 == p || $1 == q {print $2 "\t" $3; exit}' "$TMAP" 2>/dev/null)
      list+=$(jq -cn --arg pid "$pid" --arg r "$row" --arg cwd "$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)" \
        '($r | split("\t")) as $x | {pid:($pid|tonumber), terminal:($x[0] // null), where:($x[1] // null), cwd:$cwd}')$'\n'
    done <<<"$pids"
    rl=$("$APP/mods/aio-usage/codex-limits.sh" "$d" 2>/dev/null)
    jq -cn --arg n "$n" --arg d "$d" --argjson l "$(codex_login "$d")" --argjson rl "${rl:-null}" \
      --argjson list "$(printf '%s' "$list" | jq -s -c .)" \
      '{name:$n, dir:$d, email:null, org:null} + $l + {agents:($list | length), agentList:$list, rateLimits:$rl}'
  done | jq -s -c --argjson args "$args" '{argv:$args, accounts:.}'
}
cmd_codex_init() {
  local dir=$1 share=${2:-} src="$HOME/.codex" x
  mkdir -p "$dir" && chmod 700 "$dir" || { echo '{"error":"cannot create folder"}'; return; }
  if [ "$share" = "share" ]; then
    [ -f "$dir/config.toml" ] || { [ -f "$src/config.toml" ] && cp -p "$src/config.toml" "$dir/config.toml"; }
    for x in AGENTS.md prompts rules; do [ -e "$src/$x" ] && [ ! -e "$dir/$x" ] && ln -s "$src/$x" "$dir/$x"; done
    # your own skills only: Codex keeps its built-in ones in skills/.system of every folder
    mkdir -p "$dir/skills"
    for x in "$src"/skills/*; do [ -e "$x" ] && [ ! -e "$dir/skills/${x##*/}" ] && ln -s "$x" "$dir/skills/${x##*/}"; done
  fi
  jq -cn --arg d "$dir" '{ok:true, dir:$d}'
}

# ---------- Antigravity CLI (agy): one login; everything known comes from agy-statusline.sh snapshots ----------
agy_json() {
  command -v agy >/dev/null || { echo null; return; }
  local f pid row list="" last=null line
  line=$(jq -r '.statusLine | if type == "object" then .command // "" else "" end' "$AGY_HOME/settings.json" 2>/dev/null)
  ls "$AGY_HOME"/statusline-cache/*.json >/dev/null 2>&1 && \
    last=$(cat "$AGY_HOME"/statusline-cache/*.json | jq -s -c 'sort_by(.captured_at) | last // null' 2>/dev/null || echo null)
  for pid in $(pgrep -x agy 2>/dev/null); do
    row=$(awk -F'\t' -v p="$pid" '$1 == p {print $2 "\t" $3; exit}' "$TMAP" 2>/dev/null)
    list+=$(jq -cn --arg pid "$pid" --arg r "$row" --arg cwd "$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)" \
      '($r | split("\t")) as $x | {pid:($pid|tonumber), terminal:($x[0] // null), where:($x[1] // null), cwd:$cwd}')$'\n'
  done
  jq -cn --argjson s "$last" --arg line "$line" --argjson list "$(printf '%s' "$list" | jq -s -c .)" \
    '{argv:["agy"], email:($s.email // null), org:($s.plan_tier // null), agents:($list | length), agentList:$list,
      statusLine:(if $line == "" then "none" elif ($line | contains("agy-statusline.sh")) then "aio" else "other" end)}'
}
cmd_agy_setup() {
  local f="$AGY_HOME/settings.json" tmp
  mkdir -p "$AGY_HOME"; [ -s "$f" ] || echo '{}' > "$f"
  tmp=$(mktemp "$AGY_HOME/.settings.XXXXXX")
  if jq --arg c "bash \"$APP/mods/aio-usage/agy-statusline.sh\"" \
      'if (.statusLine | type) == "object" and (.statusLine.command // "") != "" then error("taken") else .statusLine = {type:"command", command:$c} end' "$f" > "$tmp" 2>/dev/null; then
    cp -p "$f" "$f.before-aio"; mv -f "$tmp" "$f"; echo '{"ok":true}'
  else rm -f "$tmp"; echo '{"error":"settings.json has another statusLine or cannot be read; nothing was changed"}'; fi
}

cmd_status() {
  terminal_map
  local cx ag; cx=$(codex_json); ag=$(agy_json)
  cmd_dirs | while IFS=$'\t' read -r n d; do account_json "$n" "$d"; done \
    | jq -s -c --argjson now "$(date +%s)" --argjson cx "${cx:-null}" --argjson ag "${ag:-null}" '{checked_at:$now, accounts:., codex:$cx, agy:$ag}'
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
  codex-dirs) cmd_codex_dirs ;;
  codex-pids) cmd_codex_pids ;;
  codex-init) shift; cmd_codex_init "$@" ;;
  codex-login) codex_login "$2" ;;
  agy-setup) cmd_agy_setup ;;
  *) echo '{"error":"usage: accounts.sh dirs | status | init <dir> [share] | codex-dirs | codex-pids | codex-init <dir> [share] | agy-setup"}' ;;
esac
