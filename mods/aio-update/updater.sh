#!/usr/bin/env bash
# Backend of the aio-update Herdr mod (part of AIO). Agents: Claude Code and, when installed, Codex CLI and
# Antigravity CLI (agy).
#
#   updater.sh status              JSON: installed + latest Claude Code version, Claude sessions
#                                  inside Herdr (restartable) and outside Herdr (manual).
#   updater.sh run [--no-update]   `claude update` when a newer version exists, then restart every
#                                  outdated Claude session in Herdr and resume the SAME session
#                                  (claude --resume <id>). Busy agents, and agents with unsent text in their input
#                                  box, are waited for, never interrupted.
#   updater.sh restart <terminal>  Restart + resume one Herdr terminal (for testing).
#   updater.sh move <terminal> <account>  Copy the conversation of an idle Claude agent to another account. Prints
#                                  {ok, file, folder, argv} to open it with, or {wait} / {error}. The agent itself, its
#                                  tab and its own transcript are left as they are.
#   updater.sh self-status [--force]  JSON: is a newer AIO (these mods) on GitHub? Checks once a day.
#   updater.sh self-update         Install the newer AIO mods (Herdr reloads them live).
#
# Codex: installed vs npm @openai/codex, `codex update`, and every Codex in a Herdr terminal that was
# started before the installed codex changed is restarted with `codex resume <id>` (left alone when the id is unknown).
# Antigravity: `agy --version` vs its release manifest, `agy update`, and every agy in a Herdr terminal whose version
# (from its statusLine snapshot, aio-usage/agy-statusline.sh) is old is resumed with `agy --conversation <id>`.
# Needs: bash, curl, jq, herdr-core, claude (codex optional). Log: ~/.config/herdr-app/data/aio-update.log
# Env:   CLAUDE_UPDATE_CHANNEL=latest|stable  (npm dist-tag to compare with, default latest)
set -uo pipefail

# `hc send` from inside a Herdr terminal wraps text in <hc from=...>; without these vars it types plain text.
unset HC_SCOPE HC_TERMINAL_ID HC_TERMINAL_SOCKET
export PATH="$HOME/.local/bin:$HOME/.claude/local:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

# Codex may live in a node version manager folder that a GUI app's PATH does not include
for d in "$HOME"/.nvm/versions/node/*/bin "$HOME"/.volta/bin "$HOME"/.local/share/fnm/aliases/default/bin "$HOME"/.bun/bin; do
  [ -x "$d/codex" ] && PATH="$PATH:$d"
done
export PATH
HERE="$(cd "$(dirname "$0")" && pwd)"
HC="$(command -v herdr-core || command -v hc || echo "$HOME/.local/bin/herdr-core")"
CLAUDE="$(command -v claude || echo "$HOME/.local/bin/claude")"
SESS="$HOME/.claude/sessions"   # default account; others: aio-accounts (CLAUDE_CONFIG_DIR folders)
ACCTS="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/aio-accounts/accounts.sh"
account_dirs() { if [ -x "$ACCTS" ]; then "$ACCTS" dirs; else printf 'default\t%s\n' "$HOME/.claude"; fi; }
# the session file of a claude pid, in whichever account folder it lives
find_sess() { local n d; while IFS=$'\t' read -r n d; do [ -f "$d/sessions/$1.json" ] && { echo "$d/sessions/$1.json"; return; }; done < <(account_dirs); }
# "name<TAB>dir" of the account a session file belongs to
acct_of() { local n d; while IFS=$'\t' read -r n d; do case "$1" in "$d"/sessions/*) printf '%s\t%s\n' "$n" "$d"; return ;; esac; done < <(account_dirs); }
LOG="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/data/aio-update.log"
CHANNEL="${CLAUDE_UPDATE_CHANNEL:-latest}"
CODEX="$(command -v codex || true)"
AGY="$(command -v agy || true)"
AGY_CACHE="$HOME/.gemini/antigravity-cli/statusline-cache"
AGY_MANIFESTS="https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests"   # as its installer

fail_json() { printf '{"error":"%s"}\n' "$1"; exit 0; }

installed() { "$CLAUDE" --version 2>/dev/null | awk '{print $1; exit}'; }
latest() {
  curl -fsS --max-time 15 https://registry.npmjs.org/-/package/@anthropic-ai/claude-code/dist-tags \
    | jq -r --arg c "$CHANNEL" '.[$c] // empty'
}
# ver_lt A B -> true when A < B
ver_lt() { [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | head -1)" = "$1" ]; }

# Herdr terminals whose foreground program is claude: "terminal pid"
herdr_claude() {
  "$HC" ls --json 2>/dev/null | jq -r '.terminals[] | select(.state=="live") | .address' | while read -r t; do
    "$HC" get "$t" --json 2>/dev/null | jq -r --arg t "$t" \
      'select(.foreground.argv[0] // "" | test("(^|/)claude$")) | "\($t) \(.foreground.pid)"'
  done
}

# ---------- Codex ----------
# every codex install on PATH, one per real file (nvm and Homebrew npm can each have one; the shell
# runs the first on its PATH, so an update of only one of them leaves the other running old)
cx_all() {
  [ -n "$CODEX" ] || return 0
  type -ap codex 2>/dev/null | while read -r p; do printf '%s\t%s\n' "$(realpath "$p" 2>/dev/null || echo "$p")" "$p"; done \
    | awk -F'\t' '!seen[$1]++ {print $2}'
}
cx_ver() { "$1" --version 2>/dev/null | awk '{print $NF; exit}'; }
# the oldest installed version: an update is due while any install is behind
cx_installed() { cx_all | while read -r p; do cx_ver "$p"; done | grep . | sort -V | head -1; }
cx_installs_json() { cx_all | while read -r p; do jq -cn --arg p "$p" --arg v "$(cx_ver "$p")" '{path:$p, version:$v}'; done | jq -s -c .; }
# update each install that is behind, with the npm next to it (so nvm's goes to nvm, Homebrew's to Homebrew)
cx_update_all() {   # latest
  local p v dir
  while read -r p; do
    v=$(cx_ver "$p"); [ -n "$v" ] && ver_lt "$v" "$1" || continue
    dir=$(dirname "$p")
    if [ -x "$dir/npm" ]; then
      log "codex update $v -> $1 ($p)"
      PATH="$dir:$PATH" "$dir/npm" install -g "@openai/codex@$1" 2>&1 | tail -3 | tee -a "$LOG"
    else
      log "codex update $v -> $1 ($p, codex update)"
      "$p" update 2>&1 | tee -a "$LOG"
    fi
    log "codex now: $(cx_ver "$p") ($p)"
  done < <(cx_all)
}
cx_latest() { curl -fsS --max-time 15 https://registry.npmjs.org/-/package/@openai/codex/dist-tags | jq -r '.latest // empty'; }
# when the installed codex last changed (an update rewrites it)
cx_mtime() { { cx_all | while read -r p; do stat -f %m "$(realpath "$p" 2>/dev/null || echo "$p")" 2>/dev/null; done; echo 0; } | sort -n | tail -1; }
# seconds since a process started (macOS ps has no etimes)
age_of() { ps -o etime= -p "$1" 2>/dev/null | awk '{n=split($1,a,/[-:]/); s=0; if(n==4)s=a[1]*86400+a[2]*3600+a[3]*60+a[4]; else if(n==3)s=a[1]*3600+a[2]*60+a[3]; else s=a[1]*60+a[2]; print s}'; }
# Herdr terminals whose foreground program is codex (native binary or the npm codex.js wrapper): "terminal pid"
herdr_codex() {
  [ -n "$CODEX" ] || return 0
  "$HC" ls --json 2>/dev/null | jq -r '.terminals[] | select(.state=="live") | .address' | while read -r t; do
    "$HC" get "$t" --json 2>/dev/null | jq -r --arg t "$t" \
      'select([.foreground.argv[0:2][]? // ""] | any(test("(^|/)codex(\\.js)?$"))) | "\($t) \(.foreground.pid)"'
  done
}
# the session (UUID) a running codex writes to: its open rollout-*.jsonl (the process or its children)
cx_session() {
  local pids f; pids="$1 $(pgrep -P "$1" 2>/dev/null | tr '\n' ' ')"
  for p in $pids; do
    f=$(lsof -p "$p" -Fn 2>/dev/null | sed -n 's/^n//p' | grep -E '/rollout-.*\.jsonl$' | head -1)
    [ -n "$f" ] && { cx_file_id "$f"; return; }
  done
  cx_guess "$1"
}
cx_file_id() { basename "$1" .jsonl | grep -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'; }
# No session file is open: the one written in this folder since that codex started, but only when there is exactly one
# and no other codex works in the folder. Otherwise nothing: a guess could reopen another agent's conversation.
cx_guess() {   # pid
  local cwd dir age p f found="" n=0
  cwd=$(cx_cwd "$1"); age=$(age_of "$1"); [ -n "$cwd" ] && [ -n "$age" ] || return 0
  for p in $(pgrep -x codex 2>/dev/null); do
    [ "$p" = "$1" ] || [ "$(ps -o ppid= -p "$p" | tr -d ' ')" = "$1" ] || [ "$(cx_cwd "$p")" != "$cwd" ] || return 0
  done
  dir=$(cx_home "$1")
  while IFS= read -r f; do
    [ "$(head -1 "$f" | jq -r '.payload.cwd // empty' 2>/dev/null)" = "$cwd" ] && { found=$f; n=$((n + 1)); }
  done < <(find "$dir/sessions" -name 'rollout-*.jsonl' -exec stat -f '%m %N' {} + 2>/dev/null | awk -v t="$(( $(date +%s) - age ))" '$1 >= t {sub(/^[0-9]+ /, ""); print}')
  [ $n -eq 1 ] && cx_file_id "$found"
  return 0
}
cx_rollout() {   # path of the open rollout file, if any
  local p f; for p in $1 $(pgrep -P "$1" 2>/dev/null); do
    f=$(lsof -p "$p" -Fn 2>/dev/null | sed -n 's/^n//p' | grep -E '/rollout-.*\.jsonl$' | head -1)
    [ -n "$f" ] && { echo "$f"; return; }
  done
}
# Herdr reports no status for Codex: idle = Herdr says idle/done, or its session file is quiet for 60 s
cx_idle() {   # terminal pid
  local hs f m; hs=$("$HC" get "$1" --json 2>/dev/null | jq -r '.status.state // empty')
  case "$hs" in idle|done) return 0 ;; working|blocked) return 1 ;; esac
  f=$(cx_rollout "$2"); [ -z "$f" ] && return 0
  m=$(stat -f %m "$f" 2>/dev/null || echo 0); [ $(( $(date +%s) - m )) -ge 60 ]
}
cx_cwd() { lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1; }
cx_outdated() { local m a; m=$(cx_mtime); a=$(age_of "$1"); [ -n "$a" ] && [ $(( $(date +%s) - a )) -lt "$m" ]; }
cx_rows() {
  local rows="[]"
  while read -r t pid; do
    [ -z "$t" ] && continue
    local st sid old=false
    if cx_idle "$t" "$pid"; then st=idle; else st=working; fi
    sid=$(cx_session "$pid"); cx_outdated "$pid" && old=true
    rows=$(jq -c --argjson r "$rows" --arg t "$t" --argjson pid "$pid" --arg st "$st" --arg sid "$sid" --argjson old $old \
      '$r + [{terminal:$t, pid:$pid, status:$st, sessionId:(if $sid=="" then null else $sid end), outdated:$old}]' <<<null)
  done < <(herdr_codex)
  echo "$rows"
}

# "CODEX_HOME=<dir> " for a Codex of another account (aio-accounts), else nothing: its sessions live in that folder
cx_env() { local d; d=$(cx_home "$1"); [ "$d" = "$HOME/.codex" ] || printf 'CODEX_HOME=%q ' "$d"; }   # pid
cx_home() {   # pid -> its account folder
  local p d list; [ -x "$ACCTS" ] && list=$("$ACCTS" codex-pids)
  for p in $1 $(pgrep -P "$1" 2>/dev/null); do
    d=$(awk -F'\t' -v p="$p" '$1 == p {print $3; exit}' <<<"${list:-}"); [ -n "$d" ] && { echo "$d"; return; }
  done
  echo "$HOME/.codex"
}

# ---------- Antigravity CLI ----------
semver() { grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1; }
ag_installed() { [ -n "$AGY" ] && "$AGY" --version </dev/null 2>/dev/null | semver; }
ag_latest() {
  local a; case "$(uname -m)" in arm64|aarch64) a=arm64 ;; *) a=amd64 ;; esac
  curl -fsS --max-time 15 "$AGY_MANIFESTS/$(uname -s | tr 'A-Z' 'a-z')_$a.json" | jq -r '.version // empty' | semver
}
herdr_agy() {   # "terminal pid"
  [ -n "$AGY" ] || return 0
  "$HC" ls --json 2>/dev/null | jq -r '.terminals[] | select(.state=="live") | .address' | while read -r t; do
    "$HC" get "$t" --json 2>/dev/null | jq -r --arg t "$t" \
      'select(.foreground.argv[0] // "" | test("(^|/)agy$")) | "\($t) \(.foreground.pid)"'
  done
}
# the snapshot of a running agy; one from before it started belongs to an earlier process with the same number
ag_snap() {   # pid
  local age; age=$(age_of "$1")
  jq -c --argjson since "$(( $(date +%s) - ${age:-0} - 2 ))" 'if .captured_at >= $since then . else {} end' "$AGY_CACHE/$1.json" 2>/dev/null | grep . || echo '{}'
}
ag_state() {   # pid -> idle | working | waiting | unknown (no statusLine snapshot)
  ag_snap "$1" | jq -r 'if .tool_confirmation_pending then "waiting" elif .agent_state == null then "unknown"
    elif .agent_state == "idle" and (.pending_input_count // 0) == 0 and (.task_count // 0) == 0 then "idle" else "working" end'
}
ag_old() { local v; v=$(ag_snap "$1" | jq -r '.version // empty' | semver); [ -n "$v" ] && [ -n "$2" ] && ver_lt "$v" "$2"; }   # pid installed
ag_rows() {   # installed
  local rows="[]" t pid old
  while read -r t pid; do
    [ -z "$t" ] && continue
    old=false; ag_old "$pid" "$1" && old=true
    rows=$(ag_snap "$pid" | jq -c --argjson r "$rows" --arg t "$t" --argjson pid "$pid" --arg st "$(ag_state "$pid")" --argjson old $old \
      '$r + [{terminal:$t, pid:$pid, status:$st, name:.conversation_title, version, sessionId:.conversation_id, outdated:$old}]')
  done < <(herdr_agy)
  echo "$rows"
}

cmd_status() {
  command -v jq >/dev/null || fail_json "jq is not installed (brew install jq)"
  [ -x "$HC" ] || fail_json "herdr-core not found"
  [ -x "$CLAUDE" ] || fail_json "claude not found"
  local inst lat herdr_pids="" rows="[]" outside="[]" lang
  inst=$(installed); lat=$(latest || true)
  lang=$(defaults read -g AppleLanguages 2>/dev/null | sed -n 2p | tr -dc 'a-zA-Z-' | cut -c1-2)
  [ -z "$lang" ] && lang=$(echo "${LANG:-en}" | cut -c1-2)
  while read -r t pid; do
    [ -z "$t" ] && continue
    herdr_pids+=" $pid "
    f=$(find_sess "$pid"); [ -n "$f" ] || continue
    rows=$(jq -c --arg t "$t" --arg a "$(acct_of "$f" | cut -f1)" --argjson r "$rows" '$r + [{terminal:$t, pid, sessionId, version, status, name, account:$a}]' "$f")
  done < <(herdr_claude)
  for f in $(account_dirs | cut -f2 | while read -r d; do ls "$d"/sessions/*.json 2>/dev/null; done); do
    [ -f "$f" ] || continue
    pid=$(jq -r .pid "$f"); kill -0 "$pid" 2>/dev/null || continue
    [[ "$herdr_pids" == *" $pid "* ]] && continue
    [ "$(jq -r .kind "$f")" = "interactive" ] || continue
    outside=$(jq -c --argjson o "$outside" '$o + [{pid, sessionId, version, status, name}]' "$f")
  done
  local codex=null
  if [ -n "$CODEX" ]; then
    codex=$(jq -cn --arg i "$(cx_installed)" --arg l "$(cx_latest || true)" --argjson h "$(cx_rows)" --argjson all "$(cx_installs_json)" \
      '{installed:$i, latest:$l, herdr:$h, installs:$all}')
  fi
  local agy=null agi
  if [ -n "$AGY" ]; then
    agi=$(ag_installed)
    agy=$(jq -cn --arg i "$agi" --arg l "$(ag_latest || true)" --argjson h "$(ag_rows "$agi")" '{installed:$i, latest:$l, herdr:$h}')
  fi
  jq -n --argjson ag "$agy" --arg i "$inst" --arg l "$lat" --arg lang "$lang" --argjson s "$rows" --argjson o "$outside" --argjson cx "$codex" \
    --argjson run "$([ -n "$(running_pid)" ] && echo true || echo false)" \
    '{installed:$i, latest:$l, systemLang:$lang, herdr:$s, outside:$o, codex:$cx, agy:$ag, running:$run}'
}

log() { echo "$(date '+%H:%M:%S') $*" | tee -a "$LOG"; }
# log "waiting" once per agent and state, not every 10 s
WAITED=" "
waiting() { case "$WAITED" in *" $1=$2 "*) return ;; esac; WAITED="$WAITED$1=$2 "; log "[$1] waiting: agent is $2 (restarted once idle)"; }
LOCK="$(dirname "$LOG")/aio-update.lock"
running_pid() { local p; p=$(cat "$LOCK" 2>/dev/null); [ -n "$p" ] && kill -0 "$p" 2>/dev/null && echo "$p"; }

# The command line to resume with: same claude flags as before, minus the first prompt and any session choice.
resume_cmd() {   # info-json sid
  local flags; flags=$("$CLAUDE" --help 2>/dev/null | jq -R -s -c -f "$HERE/claude-flags.jq" 2>/dev/null)
  [ -n "$flags" ] || flags="{}"
  jq -r --arg sid "$2" --argjson flags "$flags" -f "$HERE/resume-args.jq" <<<"$1"
}

is_live() { [ "$("$HC" get "$1" --json 2>/dev/null | jq -r .state)" = live ]; }
box_text() { "$HC" read "$1" 2>/dev/null | jq -R -s -r -f "$HERE/input-box.jq" 2>/dev/null; }
# Is there unsent text in the input box? "/exit" would be glued to it and sent to the agent. Claude also shows grey
# suggestions there, which look the same on screen: those vanish when a letter is typed, so type one and take it back.
has_draft() {   # terminal
  local after; [ -n "$(box_text "$1")" ] || return 1
  "$HC" keys "$1" x >/dev/null 2>&1; sleep 0.5; after=$(box_text "$1"); "$HC" keys "$1" backspace >/dev/null 2>&1
  [ "$after" != "x" ]
}

# The same two questions for Codex and Antigravity. Unsent text: type a letter, compare the screens, take it back.
box_empty() {   # terminal
  local a b; a=$("$HC" read "$1" 2>/dev/null)
  "$HC" keys "$1" x >/dev/null 2>&1; sleep 0.5; b=$("$HC" read "$1" 2>/dev/null); "$HC" keys "$1" backspace >/dev/null 2>&1
  [ "$(jq -n --arg a "$a" --arg b "$b" '[$a, $b]' | jq -f "$HERE/probe.jq" 2>/dev/null)" = true ]
}
clear_box() {   # terminal -> false: leave the agent alone for now
  box_empty "$1" && { sleep 0.5; return 0; }
  [ -n "${FORCE:-}" ] || { waiting "$1" "unsent text"; return 1; }
  sleep 0.5; log "[$1] unsent text in the input box is dropped"
  "$HC" keys "$1" ctrl+c >/dev/null 2>&1; sleep 1
}
# --image belongs to the first prompt, --worktree would make another checkout
CX_DROP='["--last","--all","--include-non-interactive","-i","--image","--worktree"]'
cx_resume_cmd() {   # info-json sid supports-no-daemon
  local flags cmd; flags=$("$CODEX" --help 2>/dev/null | jq -R -s -c -f "$HERE/codex-flags.jq" 2>/dev/null); [ -n "$flags" ] || flags="{}"
  cmd=$(jq -r --arg sid "" --argjson flags "$flags" --argjson spec "$(jq -cn --arg s "$2" --argjson d "$CX_DROP" '{cmd:["codex","resume",$s], drop:$d}')" \
    -f "$HERE/resume-args.jq" <<<"$1")
  [ -n "$cmd" ] || return 1
  [ -n "$3" ] && [[ "$cmd" != *"'--no-daemon'"* ]] && cmd="$cmd --no-daemon"
  echo "$cmd"
}
# flags as in Antigravity's CLI reference; prompts and everything that picks a conversation or project anew are left out
AG_FLAGS='{"--mode":"one","--model":"one","--effort":"one","--agent":"one","--add-dir":"one","--settings":"one","--project":"one","--log-file":"one",
  "-c":"bool","--continue":"bool","--conversation":"one","-r":"opt","--resume":"opt","-i":"one","--prompt-interactive":"one","--new-project":"bool",
  "--sandbox":"bool","--dangerously-skip-permissions":"bool","--remote-control":"bool","--server":"bool","--no-server":"bool","--remote-agent":"bool","--disable-slash-commands":"bool"}'
AG_DROP='["-c","--continue","--conversation","-r","--resume","-i","--prompt-interactive","--new-project"]'
ag_resume_cmd() {   # info-json sid
  jq -r --arg sid "" --argjson flags "$AG_FLAGS" --argjson spec "$(jq -cn --arg s "$2" --argjson d "$AG_DROP" '{cmd:["agy","--conversation",$s], drop:$d}')" \
    -f "$HERE/resume-args.jq" <<<"$1"
}

restart_one() {   # terminal pid
  local t=$1 pid=$2 f sid cwd st argv0 space tab info hs cmd
  # one restart per terminal at a time ("Restart now" and the waiting run must not both type the resume)
  local tl="$LOCK.$t"
  mkdir "$tl" 2>/dev/null || { [ -n "$(find "$tl" -maxdepth 0 -mmin +2 2>/dev/null)" ] && rmdir "$tl" && mkdir "$tl"; } || return 1
  trap 'rmdir "'"$tl"'" 2>/dev/null; trap - RETURN' RETURN
  f=$(find_sess "$pid")
  [ -n "$f" ] || { log "[$t] skip: no session data for pid $pid"; return 0; }
  local adir; adir=$(acct_of "$f" | cut -f2)
  sid=$(jq -r .sessionId "$f"); cwd=$(jq -r .cwd "$f")
  kill -0 "$pid" 2>/dev/null || { log "[$t] already exited, skip"; return 0; }
  # only an idle agent is restarted; any other state (busy, shell, waiting) is retried next round,
  # so one working agent never holds up the others
  st=$(jq -r .status "$f" 2>/dev/null)
  if [ "$st" != "idle" ] && [ -z "${FORCE:-}" ]; then waiting "$t" "$st"; return 1; fi

  info=$("$HC" get "$t" --json)
  argv0=$(jq -r '.argv[0]' <<<"$info")
  space=$(jq -r '.labels["herdr.space"] // empty' <<<"$info")
  tab=$(jq -r '.labels["herdr.tab"] // empty' <<<"$info")
  cmd=$(resume_cmd "$info" "$sid")
  [ -n "$cmd" ] || { log "[$t] could not build the resume command, retry later"; return 1; }
  # a session that never got a message has no transcript, and --resume would fail: start it fresh instead
  if ! ls "${adir:-$HOME/.claude}"/projects/*/"$sid".jsonl >/dev/null 2>&1; then
    cmd="${cmd% \'--resume\' \'$sid\'}"
    log "[$t] session $sid has no messages yet: reopening without --resume"
  fi
  # another account: resume with the same CLAUDE_CONFIG_DIR, where its transcript lives
  [ -n "$adir" ] && [ "$adir" != "$HOME/.claude" ] && cmd="CLAUDE_CONFIG_DIR='$adir' $cmd"
  hs=$(jq -r '.status.state // empty' <<<"$info")
  case "$hs" in idle|done) ;; *) [ -z "${FORCE:-}" ] && { log "[$t] herdr status '$hs', retry later"; return 1; } ;; esac

  if has_draft "$t"; then
    [ -n "${FORCE:-}" ] || { waiting "$t" "unsent text"; return 1; }
    sleep 0.5; log "[$t] unsent text in the input box is dropped: $(box_text "$t" | cut -c1-200)"
    "$HC" keys "$t" ctrl+c >/dev/null 2>&1; sleep 1   # once: clears the box
  fi
  log "[$t] /exit (session $sid)"
  "$HC" send "$t" "/exit" >/dev/null 2>&1 || { log "[$t] could not send /exit, retry later"; return 1; }
  for _ in $(seq 1 15); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
  if kill -0 "$pid" 2>/dev/null; then   # fallback: ctrl+c twice
    "$HC" keys "$t" ctrl+c ctrl+c >/dev/null 2>&1
    for _ in $(seq 1 15); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
  fi
  if kill -0 "$pid" 2>/dev/null; then log "[$t] FAILED: claude did not exit"; return 1; fi

  sleep 1
  if [[ "$argv0" =~ (^|/)claude$ ]] || ! is_live "$t"; then
    # no shell is left (claude ran without one, or in a pane reopened here before): new pane in the same tab
    "$HC" run --bg --keep --no-parent --cwd "$cwd" \
      ${space:+--label herdr.space=$space} ${tab:+--label herdr.tab=$tab} \
      -- bash -lc "$cmd" >/dev/null
    log "[$t] reopened in a new pane: $cmd"
  else
    "$HC" send "$t" "cd $(printf %q "$cwd") && $cmd" >/dev/null 2>&1 || { log "[$t] FAILED: could not type the resume command: $cmd"; return 0; }
    log "[$t] OK: $cmd"
  fi
}

cmd_move() {   # terminal account
  local t=$1 to=$2 info pid f src dst sid cwd tr proj new mem flags argv st cfg pf
  say() { jq -cn --arg k "$1" --arg v "$2" '{($k):$v}'; }
  info=$("$HC" get "$t" --json 2>/dev/null); pid=$(jq -r '.foreground.pid // empty' <<<"$info" 2>/dev/null)
  f=$([ -n "$pid" ] && find_sess "$pid"); [ -n "$f" ] || { say error no_agent; return; }
  src=$(acct_of "$f" | cut -f2); dst=$(account_dirs | awk -F'\t' -v n="$to" '$1 == n {print $2; exit}')
  [ -n "$dst" ] && [ -d "$dst" ] && [ "$dst" != "$src" ] || { say error no_account; return; }
  if [ "$dst" = "$HOME/.claude" ]; then cfg="$HOME/.claude.json"; else cfg="$dst/.claude.json"; fi
  jq -e '.oauthAccount' "$cfg" >/dev/null 2>&1 || { say error not_logged_in; return; }
  st=$(jq -r .status "$f"); [ "$st" = idle ] || { say wait "$st"; return; }   # its last answer must be complete
  sid=$(jq -r .sessionId "$f"); cwd=$(jq -r .cwd "$f")
  tr=$(ls "$src"/projects/*/"$sid".jsonl 2>/dev/null | head -1); [ -n "$tr" ] || { say error no_messages; return; }
  has_draft "$t" && { say error draft; return; }
  proj=$(basename "$(dirname "$tr")"); new=$(uuidgen | tr 'A-Z' 'a-z')
  flags=$("$CLAUDE" --help 2>/dev/null | jq -R -s -c -f "$HERE/claude-flags.jq" 2>/dev/null); [ -n "$flags" ] || flags="{}"
  argv=$(jq -r --arg sid "" --argjson flags "$flags" --argjson spec "$(jq -cn --arg s "$new" '{cmd:["claude","--resume",$s], argv:true}')" -f "$HERE/resume-args.jq" <<<"$info")
  [ -n "$argv" ] || { say error failed; return; }
  # project memory is kept per account: point to the one this conversation used (once; a second move keeps the first).
  # No --add-dir: Claude Code would stop at a trust question every time it starts
  mem="$src/projects/$proj/memory"
  if [ -f "$mem/MEMORY.md" ]; then
    pf=$(jq -r '"--append-system-prompt-file" as $f | . as $a | [range(0; length) | if $a[.] == $f then $a[. + 1] elif ($a[.] | startswith($f + "=")) then $a[.][($f | length) + 1:] else empty end][0] // empty' <<<"$argv")
    case "$pf" in ""|/*) ;; *) pf="$cwd/$pf" ;; esac
    if [ -n "$pf" ] && [ ! -r "$pf" ]; then say error failed; return; fi
    argv=$(jq -c --arg m "$mem" --rawfile file "${pf:-/dev/null}" -f "$HERE/moved-note.jq" <<<"$argv"); [ -n "$argv" ] || { say error failed; return; }
  fi
  # only the id field is changed: other mentions of the old id are paths to files that stay with the old session
  mkdir -p "$dst/projects/$proj" && sed "s/\"sessionId\":\"$sid\"/\"sessionId\":\"$new\"/g" "$tr" > "$dst/projects/$proj/.$new.tmp" \
    && chmod 600 "$dst/projects/$proj/.$new.tmp" && mv "$dst/projects/$proj/.$new.tmp" "$dst/projects/$proj/$new.jsonl" \
    || { rm -f "$dst/projects/$proj/.$new.tmp"; say error failed; return; }
  jq -cn --arg c "$cwd" --argjson a "$argv" --arg d "$dst" --arg h "$HOME/.claude" --arg s "$new" --arg f "$dst/projects/$proj/$new.jsonl" \
    '{ok:true, file:$f, folder:$c, sessionId:$s, argv:((if $d == $h then [] else ["env", "CLAUDE_CONFIG_DIR=\($d)"] end) + $a)}'
}

cx_restart_one() {   # terminal pid
  local t=$1 pid=$2 info hs argv0 space tab sid cwd cmd nd=""
  local tl="$LOCK.$t"
  mkdir "$tl" 2>/dev/null || { [ -n "$(find "$tl" -maxdepth 0 -mmin +2 2>/dev/null)" ] && rmdir "$tl" && mkdir "$tl"; } || return 1
  trap 'rmdir "'"$tl"'" 2>/dev/null; trap - RETURN' RETURN
  kill -0 "$pid" 2>/dev/null || { log "[$t] codex already exited, skip"; return 0; }
  cx_idle "$t" "$pid" || [ -n "${FORCE:-}" ] || { waiting "$t" "codex working"; return 1; }
  info=$("$HC" get "$t" --json); argv0=$(jq -r '.argv[0]' <<<"$info")
  space=$(jq -r '.labels["herdr.space"] // empty' <<<"$info"); tab=$(jq -r '.labels["herdr.tab"] // empty' <<<"$info")
  sid=$(cx_session "$pid"); cwd=$(cx_cwd "$pid")
  [ -n "$sid" ] || { log "[$t] skip: codex session unknown (nothing was asked yet, or it cannot be told apart); restart it yourself"; return 0; }
  # without the shared daemon, as Herdr starts Codex (a daemon would stop with the first terminal)
  "$CODEX" --help 2>/dev/null | grep -q -- '--no-daemon' && nd=1
  cmd=$(cx_resume_cmd "$info" "$sid" "$nd") || { log "[$t] could not build the resume command, retry later"; return 1; }
  cmd="$(cx_env "$pid")$cmd"
  clear_box "$t" || return 1
  log "[$t] codex /quit (session $sid)"
  "$HC" send "$t" "/quit" >/dev/null 2>&1 || { log "[$t] could not send /quit, retry later"; return 1; }
  for _ in $(seq 1 15); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
  if kill -0 "$pid" 2>/dev/null; then
    "$HC" keys "$t" ctrl+c ctrl+c >/dev/null 2>&1
    for _ in $(seq 1 15); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
  fi
  if kill -0 "$pid" 2>/dev/null; then log "[$t] FAILED: codex did not exit"; return 1; fi
  sleep 1
  if [[ "$argv0" =~ (^|/)codex(\.js)?$ ]] || ! is_live "$t"; then
    "$HC" run --bg --keep --no-parent ${cwd:+--cwd "$cwd"} \
      ${space:+--label herdr.space=$space} ${tab:+--label herdr.tab=$tab} -- bash -lc "$cmd" >/dev/null
    log "[$t] reopened in a new pane: $cmd"
  else
    "$HC" send "$t" "${cwd:+cd $(printf %q "$cwd") && }$cmd" >/dev/null
    log "[$t] OK: $cmd"
  fi
}

ag_restart_one() {   # terminal pid
  local t=$1 pid=$2 info argv0 space tab sid cwd cmd st
  local tl="$LOCK.$t"
  mkdir "$tl" 2>/dev/null || { [ -n "$(find "$tl" -maxdepth 0 -mmin +2 2>/dev/null)" ] && rmdir "$tl" && mkdir "$tl"; } || return 1
  trap 'rmdir "'"$tl"'" 2>/dev/null; trap - RETURN' RETURN
  kill -0 "$pid" 2>/dev/null || { log "[$t] already exited, skip"; return 0; }
  sid=$(ag_snap "$pid" | jq -r '.conversation_id // empty'); cwd=$(cx_cwd "$pid")
  # the id is typed into a shell: only an id may pass
  [[ "$sid" =~ ^[A-Za-z0-9-]+$ ]] || { log "[$t] skip: no conversation known for agy (its statusLine is not set, or nothing was asked yet)"; return 0; }
  st=$(ag_state "$pid")
  [ "$st" = idle ] || [ -n "${FORCE:-}" ] || { waiting "$t" "$st"; return 1; }
  info=$("$HC" get "$t" --json); argv0=$(jq -r '.argv[0]' <<<"$info")
  space=$(jq -r '.labels["herdr.space"] // empty' <<<"$info"); tab=$(jq -r '.labels["herdr.tab"] // empty' <<<"$info")
  cmd=$(ag_resume_cmd "$info" "$sid"); [ -n "$cmd" ] || { log "[$t] could not build the resume command, retry later"; return 1; }
  clear_box "$t" || return 1
  log "[$t] agy /exit (conversation $sid)"
  "$HC" send "$t" "/exit" >/dev/null 2>&1 || { log "[$t] could not send /exit, retry later"; return 1; }
  for _ in $(seq 1 15); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
  if kill -0 "$pid" 2>/dev/null; then log "[$t] FAILED: agy did not exit"; return 1; fi
  sleep 1
  if [[ "$argv0" =~ (^|/)agy$ ]] || ! is_live "$t"; then
    "$HC" run --bg --keep --no-parent ${cwd:+--cwd "$cwd"} \
      ${space:+--label herdr.space=$space} ${tab:+--label herdr.tab=$tab} -- bash -lc "$cmd" >/dev/null
    log "[$t] reopened in a new pane: $cmd"
  else
    "$HC" send "$t" "${cwd:+cd $(printf %q "$cwd") && }$cmd" >/dev/null
    log "[$t] OK: $cmd"
  fi
}

cmd_run() {
  mkdir -p "$(dirname "$LOG")"
  # one run at a time: a second click joins the running one instead of starting another
  if [ -n "$(running_pid)" ]; then echo "$(date '+%H:%M:%S') already running (pid $(running_pid))" >> "$LOG"; return 0; fi
  echo $$ > "$LOCK"; trap 'rm -f "$LOCK"' EXIT
  : > "$LOG"
  log "=== start (channel $CHANNEL) ==="
  local inst lat
  inst=$(installed); lat=$(latest || true)
  if [ "${1:-}" != "--no-update" ] && [ -n "$lat" ] && ver_lt "$inst" "$lat"; then
    log "update $inst -> $lat"
    "$CLAUDE" update 2>&1 | tee -a "$LOG"
    inst=$(installed); log "installed now: $inst"
  fi
  if [ -n "$CODEX" ] && [ "${1:-}" != "--no-update" ]; then
    local ci cl; ci=$(cx_installed); cl=$(cx_latest || true)
    if [ -n "$cl" ] && ver_lt "$ci" "$cl"; then
      cx_update_all "$cl"
      log "codex installed now: $(cx_installed)"
    fi
  fi
  if [ -n "$AGY" ] && [ "${1:-}" != "--no-update" ]; then
    local ai al; ai=$(ag_installed); al=$(ag_latest || true)
    if [ -n "$ai" ] && [ -n "$al" ] && ver_lt "$ai" "$al"; then
      log "agy update $ai -> $al"
      "$AGY" update </dev/null 2>&1 | tail -3 | tee -a "$LOG"
      log "agy installed now: $(ag_installed)"
    fi
  fi
  local agi; agi=$(ag_installed)
  # restart only sessions older than the installed version; repeat until none is left
  for _ in $(seq 1 360); do
    local pending=0
    while read -r t pid; do
      [ -z "$t" ] && continue
      v=$(jq -r .version "$(find_sess "$pid")" 2>/dev/null)
      [ -n "$v" ] && ver_lt "$v" "$inst" || continue
      restart_one "$t" "$pid" || pending=1
    done < <(herdr_claude)
    while read -r t pid; do
      [ -z "$t" ] && continue
      cx_outdated "$pid" || continue
      cx_restart_one "$t" "$pid" || pending=1
    done < <(herdr_codex)
    while read -r t pid; do
      [ -z "$t" ] && continue
      ag_old "$pid" "$agi" || continue
      ag_restart_one "$t" "$pid" || pending=1
    done < <(herdr_agy)
    [ $pending -eq 0 ] && break
    sleep 10
  done
  [ $pending -ne 0 ] && log "stopped waiting after 1 hour; agents still busy were left as they are"
  log "=== done ==="
}

# ---------- AIO itself ----------
# A private clone of the AIO repo (never edited by hand) is fetched once a day and compared with the
# installed mods. "Update available" = the repo moved past the commit installed last AND its mods differ
# from the installed ones (so local edits on an up-to-date install, or a push of what is already
# installed, never raise it).
AIO_REPO="${AIO_REPO:-https://github.com/jagoanmamah/herdr-aio.git}"
AIO_BRANCH="${AIO_BRANCH:-main}"
APP_HOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
SELF="$APP_HOME/data/aio-self"
SELF_STATE="$APP_HOME/data/aio-self.json"
SELF_EVERY=86400   # check once a day
SELF_RETRY=3600    # after a failed check (offline), try again in an hour

self_fetch() {
  export GIT_TERMINAL_PROMPT=0
  local g=(git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=20)
  if [ -d "$SELF/.git" ]; then
    "${g[@]}" -C "$SELF" fetch -q --depth 30 origin "$AIO_BRANCH" 2>&1 && git -C "$SELF" reset -q --hard FETCH_HEAD
  else
    rm -rf "$SELF"; mkdir -p "$(dirname "$SELF")"
    "${g[@]}" clone -q --depth 30 --branch "$AIO_BRANCH" "$AIO_REPO" "$SELF" 2>&1
  fi
}
# mods whose files in the repo differ from the installed copy (files only installed, e.g. state, are ignored)
self_changed() {
  local d m f
  for d in "$SELF"/mods/aio-*/; do
    m=$(basename "$d")
    while IFS= read -r f; do
      cmp -s "$d/$f" "$APP_HOME/mods/$m/$f" || { echo "$m"; break; }
    done < <(cd "$d" && find . -type f ! -name '.DS_Store' | sed 's|^\./||')
  done
}
self_state() { [ -f "$SELF_STATE" ] && jq -c . "$SELF_STATE" 2>/dev/null || echo '{}'; }
self_write() { mkdir -p "$(dirname "$SELF_STATE")"; printf '%s\n' "$1" > "$SELF_STATE.tmp" && mv -f "$SELF_STATE.tmp" "$SELF_STATE"; }

# self-status [--force]: JSON {installed, remote, available, changed[], commits[], checkedAt, error?}
cmd_self_status() {
  local st now checked tried installed remote changed commits err out
  st=$(self_state); now=$(date +%s)
  checked=$(jq -r '.checkedAt // 0' <<<"$st"); tried=$(jq -r '.triedAt // 0' <<<"$st")
  if [ "${1:-}" != "--force" ] && [ $((now - checked)) -lt $SELF_EVERY ]; then echo "$st"; return; fi
  if [ "${1:-}" != "--force" ] && [ $((now - tried)) -lt $SELF_RETRY ]; then echo "$st"; return; fi
  if ! out=$(self_fetch); then
    err=$(printf '%s' "$out" | tail -1); [ -n "$err" ] || err="fetch failed"
    st=$(jq -c --arg e "$err" --argjson t "$now" '. + {error:$e, triedAt:$t}' <<<"$st"); self_write "$st"; echo "$st"; return
  fi
  remote=$(git -C "$SELF" rev-parse HEAD)
  installed=$(jq -r '.installed // empty' <<<"$st")
  changed=$(self_changed | jq -R . | jq -s -c .)
  # same content as the repo: whatever was installed, it is this commit now. With no record and other content
  # (an install older than this check, or a developer's copy ahead of GitHub) newer-or-older is unknown: no alert.
  [ "$changed" = "[]" ] && installed="$remote"
  if [ -n "$installed" ] && git -C "$SELF" cat-file -e "$installed^{commit}" 2>/dev/null; then
    commits=$(git -C "$SELF" log --format='%h %s' "$installed..$remote" | head -10 | jq -R . | jq -s -c .)
  else
    commits=$(git -C "$SELF" log --format='%h %s' -5 | jq -R . | jq -s -c .)
  fi
  st=$(jq -cn --arg i "$installed" --arg r "$remote" --argjson c "$changed" --argjson l "$commits" --argjson t "$now" \
    '{installed:$i, remote:$r, changed:$c, commits:(if $i == $r then [] else $l end),
      available:(($c|length) > 0 and $i != "" and $i != $r), checkedAt:$t, triedAt:$t}')
  self_write "$st"; echo "$st"
}

# self-update: copy every mod of the fetched repo into Herdr (Herdr reloads them live). Each file is
# written to a temp name and renamed, so this very script keeps reading its old copy while it runs.
cmd_self_update() {
  local d m f dest remote added=() st out
  # no fetch, no install: the old clone may be behind what is installed
  if ! out=$(self_fetch); then
    jq -cn --arg e "$(printf '%s' "$out" | tail -1)" '{error: (if $e == "" then "fetch failed" else $e end)}'; return
  fi
  remote=$(git -C "$SELF" rev-parse HEAD)
  for d in "$SELF"/mods/aio-*/; do
    m=$(basename "$d")
    [ -d "$APP_HOME/mods/$m" ] || added+=("$m")
    while IFS= read -r f; do
      dest="$APP_HOME/mods/$m/$f"; mkdir -p "$(dirname "$dest")"
      cp -p "$d/$f" "$dest.aio-new.$$" && mv -f "$dest.aio-new.$$" "$dest"
    done < <(cd "$d" && find . -type f ! -name '.DS_Store' | sed 's|^\./||')
  done
  st=$(jq -cn --arg r "$remote" --argjson t "$(date +%s)" \
    '{installed:$r, remote:$r, changed:[], commits:[], available:false, checkedAt:$t, triedAt:$t}')
  self_write "$st"
  printf '%s\n' "${added[@]:-}" | grep . | jq -R . | jq -s -c --argjson s "$st" '$s + {added:.}'
}

case "${1:-status}" in
  status) cmd_status ;;
  self-status) shift; cmd_self_status "$@"; exit 0 ;;
  self-update) cmd_self_update; exit 0 ;;
  run) shift; cmd_run "$@" ;;
  move) cmd_move "${2:-}" "${3:-}" ;;
  restart-codex) shift; pid=$("$HC" get "$1" --json | jq -r .foreground.pid); mkdir -p "$(dirname "$LOG")"; cx_restart_one "$1" "$pid" ;;
  restart) shift   # restart <terminal> [--force]: one agent now; --force does not wait for idle
    [ "${2:-}" = "--force" ] && { FORCE=1; log "[$1] restart now (requested; its background tasks stop)"; }
    pid=$("$HC" get "$1" --json | jq -r .foreground.pid)
    if [ -n "$(find_sess "$pid")" ]; then restart_one "$1" "$pid"
    elif herdr_agy | grep -qx "$1 $pid"; then ag_restart_one "$1" "$pid"; else cx_restart_one "$1" "$pid"; fi ;;
  stop) p=$(running_pid)   # stop a running "run" (waiting agents are left as they are)
    [ -n "$p" ] && { pkill -P "$p" 2>/dev/null; kill "$p" 2>/dev/null; }
    rm -f "$LOCK"; log "stopped by request; agents still waiting were left as they are"; log "=== done ===" ;;
  *) echo "usage: $0 status | run [--no-update] | restart <terminal> | self-status [--force] | self-update"; exit 2 ;;
esac
