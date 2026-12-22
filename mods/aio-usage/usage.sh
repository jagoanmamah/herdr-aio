#!/usr/bin/env bash
# Backend of the aio-usage Herdr mod.
#   usage.sh   -> JSON: one entry per running Claude Code session (Herdr terminal or not) with its
#                 token totals per model (main + sub-agents, deduplicated by message id), current
#                 context size and model. Cost and percentages are computed in main.js.
#   usage.sh limits   -> JSON {now, accounts, sessions: [{sessionId, terminal, pct, tokens}]}: only the plan limits per
#                 account and how full each running Claude agent is (cheap, for the warnings)
set -uo pipefail
MODE="${1:-all}"
unset HC_SCOPE HC_TERMINAL_ID HC_TERMINAL_SOCKET
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

HERE="$(cd "$(dirname "$0")" && pwd)"
# Codex may live in a node version manager folder that a GUI app's PATH does not include
for d in "$HOME"/.nvm/versions/node/*/bin "$HOME"/.volta/bin "$HOME"/.local/share/fnm/aliases/default/bin "$HOME"/.bun/bin; do
  [ -x "$d/codex" ] && PATH="$PATH:$d"
done
export PATH
HC="$(command -v herdr-core || command -v hc || echo "$HOME/.local/bin/herdr-core")"
# Claude accounts: "name<TAB>config dir" (aio-accounts), else only the default ~/.claude
ACCTS="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/aio-accounts/accounts.sh"
# name shown for the main account (~/.claude); its id stays "default"
MAINNAME=$(jq -r '.mainName // empty' "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/data/aio-accounts.json" 2>/dev/null)
account_dirs() { if [ -x "$ACCTS" ]; then "$ACCTS" dirs; else printf 'default\t%s\n' "$HOME/.claude"; fi; }
# (an older aio-accounts answers with an error line: then only ~/.codex)
codex_dirs() { { [ -x "$ACCTS" ] && "$ACCTS" codex-dirs | grep $'\t'; } || printf 'default\t%s\n' "$HOME/.codex"; }
command -v jq >/dev/null || { echo '{"error":"jq is not installed (brew install jq)"}'; exit 0; }

# "pid:terminal" pairs for Claude running in Herdr terminals (bash 3.2: no associative arrays)
TERMS=" $("$HC" ls --json 2>/dev/null | jq -r '.terminals[] | select(.state=="live") | .address' | while read -r t; do
    "$HC" get "$t" --json 2>/dev/null | jq -r --arg t "$t" \
      'select(.foreground.argv[0] // "" | test("(^|/)claude$")) | "\(.foreground.pid):\($t)"'
  done | tr '\n' ' ')"
term_of() { local x="${TERMS##* $1:}"; [ "$x" = "$TERMS" ] && return; echo "${x%% *}"; }

# live plan limits per account (throttled inside, all in parallel; idle accounts otherwise keep days-old numbers)
while IFS=$'\t' read -r _ CDIR; do "$HERE/live-limits.sh" "$CDIR" & done < <(account_dirs)
wait

out="[]"; accts="[]"
while IFS=$'\t' read -r ACCOUNT CDIR; do
SESS="$CDIR/sessions"; PROJ="$CDIR/projects"; CACHE="$CDIR/statusline-cache"   # cache written by statusline.sh
for f in "$SESS"/*.json; do
  [ -f "$f" ] || continue
  pid=$(jq -r .pid "$f"); kill -0 "$pid" 2>/dev/null || continue
  [ "$(jq -r .kind "$f")" = "interactive" ] || continue
  sid=$(jq -r .sessionId "$f")
  if [ "$MODE" = limits ]; then   # as the statusline last reported it; the transcript is not read
    [ -f "$CACHE/$sid.json" ] && out=$(jq -c --argjson o "$out" --arg s "$sid" --arg term "$(term_of "$pid")" \
      '$o + [{sessionId:$s, terminal:($term | select(. != "") // null), pct:(.context_window.used_percentage // 0),
        tokens:((.context_window.current_usage // {}) | (.input_tokens // 0) + (.cache_read_input_tokens // 0) + (.cache_creation_input_tokens // 0))}]' "$CACHE/$sid.json" 2>/dev/null || echo "$out")
    continue
  fi
  tr=$(ls "$PROJ"/*/"$sid".jsonl 2>/dev/null | head -1)
  main='{"model":null,"context":0,"messages":0,"byModel":[]}'
  subs='{"byModel":[]}'
  if [ -n "$tr" ]; then
    main=$(jq -s -c -f "$HERE/session-usage.jq" "$tr" 2>/dev/null || echo "$main")
    sd="${tr%.jsonl}/subagents"
    if ls "$sd"/*.jsonl >/dev/null 2>&1; then
      subs=$(cat "$sd"/*.jsonl | jq -s -c -f "$HERE/session-usage.jq" 2>/dev/null || echo "$subs")
    fi
  fi
  sl=null
  [ -f "$CACHE/$sid.json" ] && sl=$(jq -c '{captured_at, model: .model.id,
      ctxPct: .context_window.used_percentage, ctxSize: .context_window.context_window_size,
      ctxTokens: ((.context_window.current_usage // {}) | (.input_tokens // 0) + (.cache_read_input_tokens // 0) + (.cache_creation_input_tokens // 0)),
      cost: .cost.total_cost_usd}' "$CACHE/$sid.json" 2>/dev/null || echo null)
  out=$(jq -c --argjson o "$out" --argjson m "$main" --argjson s "$subs" --argjson sl "$sl" --arg term "$(term_of "$pid")" --arg acct "$ACCOUNT" --arg cdir "$CDIR" --arg home "$HOME/.claude" \
    '$o + [{pid, sessionId, name, cwd, status, version, account: $acct, configDir: (if $cdir == $home then null else $cdir end), terminal: ($term | select(. != "") // null),
            model: ($sl.model // $m.model), context: $m.context, compacted: ($m.compacted // false), messages: $m.messages,
            byModel: $m.byModel, subagents: $s.byModel, statusline: $sl}]' "$f")
done
# plan limits of this account, from its statusline snapshots (rules in limits.jq)
if [ "$CDIR" = "$HOME/.claude" ]; then CFG="$HOME/.claude.json"; else CFG="$CDIR/.claude.json"; fi
EMAIL=$(jq -r '.oauthAccount.emailAddress // empty' "$CFG" 2>/dev/null)
arl=null
if ls "$CACHE"/*.json >/dev/null 2>&1; then
  arl=$(jq -s -c --arg e "$EMAIL" -f "$HERE/limits.jq" "$CACHE"/*.json 2>/dev/null || echo null)
fi
accts=$(jq -c --argjson a "$accts" --arg n "$ACCOUNT" --arg e "$EMAIL" --argjson rl "${arl:-null}" --arg d "$CDIR" --arg home "$HOME/.claude" \
  --arg l "$([ "$ACCOUNT" = default ] && [ -n "$MAINNAME" ] && echo "$MAINNAME" || echo "$ACCOUNT")" \
  '$a + [{name:$n, label:$l, configDir:(if $d == $home then null else $d end), email:($e | select(. != "") // null), rateLimits:$rl}]' <<<null)
done < <(account_dirs)
# Codex accounts and their plan limits, in the same shape as the Claude ones
cxaccts="[]"
if command -v codex >/dev/null; then
  CXMAIN=$(jq -r '.codex.mainName // empty' "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/data/aio-accounts.json" 2>/dev/null)
  while IFS=$'\t' read -r n d; do
    lg='{}'; [ -x "$ACCTS" ] && lg=$("$ACCTS" codex-login "$d" | jq -c 'select(has("loggedIn"))')
    crl=$("$HERE/codex-limits.sh" "$d")
    cxaccts=$(jq -c --argjson a "$cxaccts" --arg n "$n" --arg d "$d" --argjson lg "${lg:-null}" --argjson rl "${crl:-null}" \
      --arg l "$([ "$n" = default ] && [ -n "$CXMAIN" ] && echo "$CXMAIN" || echo "$n")" --arg home "$HOME/.codex" \
      '$a + [{kind:"codex", name:$n, label:$l, configDir:(if $d == $home then null else $d end), email:$lg.email, loggedIn:($lg.loggedIn // false), rateLimits:$rl}]' <<<null)
  done < <(codex_dirs)
fi
if [ "$MODE" = limits ]; then jq -cn --argjson a "$accts" --argjson c "$cxaccts" --argjson s "$out" --argjson now "$(date +%s)" '{now:$now, accounts:$a, codexAccounts:$c, sessions:$s}'; exit 0; fi
rl=$(jq -c '[.[] | select(.rateLimits != null)] | if length == 1 then .[0].rateLimits else (map(select(.name=="default"))[0].rateLimits // .[0].rateLimits // null) end' <<<"$accts")
acct1=$(jq -c '[.[] | select(.rateLimits != null)] | if length == 1 then .[0] else (map(select(.name=="default"))[0] // null) end' <<<"$accts")
# ---------- Codex CLI (optional): every running codex process and the rollout file it writes ----------
cx="[]"
if command -v codex >/dev/null; then
  CXTERMS=" $("$HC" ls --json 2>/dev/null | jq -r '.terminals[] | select(.state=="live") | .address' | while read -r t; do
      "$HC" get "$t" --json 2>/dev/null | jq -r --arg t "$t" \
        'select([.foreground.argv[0:2][]? // ""] | any(test("(^|/)codex(\\.js)?$"))) | "\(.foreground.pid):\($t)"'
    done | tr '\n' ' ')"
  CXPIDS=$([ -x "$ACCTS" ] && "$ACCTS" codex-pids)
  for pid in $(pgrep -x codex 2>/dev/null); do
    f=""; for p in $pid $(pgrep -P "$pid" 2>/dev/null); do
      f=$(lsof -p "$p" -Fn 2>/dev/null | sed -n 's/^n//p' | grep -E '/rollout-.*\.jsonl$' | head -1); [ -n "$f" ] && break
    done
    x="${CXTERMS##* $pid:}"; term=""; [ "$x" != "$CXTERMS" ] && term="${x%% *}"
    ppid_=$(ps -o ppid= -p "$pid" | tr -d ' '); [ -z "$term" ] && { x="${CXTERMS##* $ppid_:}"; [ "$x" != "$CXTERMS" ] && term="${x%% *}"; }
    cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)
    u='{}'; [ -n "$f" ] && u=$(jq -s -c -f "$HERE/codex-usage.jq" "$f" 2>/dev/null || echo '{}')
    cx=$(jq -c --argjson c "$cx" --argjson u "$u" --argjson pid "$pid" --arg term "$term" --arg cwd "$cwd" \
      --arg acct "$(awk -F'\t' -v p="$pid" '$1 == p {print $2; exit}' <<<"$CXPIDS")" \
      '$c + [$u + {agent:"codex", account:(if $acct == "" then "default" else $acct end), pid:$pid, terminal:($term | select(. != "") // null), cwd:($u.cwd // $cwd)}]' <<<null)
  done
fi
# ---------- Antigravity CLI (optional): every running agy with the snapshot its statusLine wrote ----------
ag="[]"; agacct=null; agin=false
AGYC="$HOME/.gemini/antigravity-cli/statusline-cache"
if PATH="$PATH:$HOME/.local/bin" command -v agy >/dev/null; then
  agin=true
  AGTERMS=" $("$HC" ls --json 2>/dev/null | jq -r '.terminals[] | select(.state=="live") | .address' | while read -r t; do
      "$HC" get "$t" --json 2>/dev/null | jq -r --arg t "$t" \
        'select(.foreground.argv[0] // "" | test("(^|/)agy$")) | "\(.foreground.pid):\($t)"'
    done | tr '\n' ' ')"
  for pid in $(pgrep -x agy 2>/dev/null); do
    x="${AGTERMS##* $pid:}"; term=""; [ "$x" != "$AGTERMS" ] && term="${x%% *}"
    cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)
    # a snapshot from before this process started belongs to an earlier one with the same number
    since=$(( $(date +%s) - 2 - $(ps -o etime= -p "$pid" 2>/dev/null | awk '{n=split($1,a,/[-:]/); s=0; m[1]=1; m[2]=60; m[3]=3600; m[4]=86400; for(i=n;i>0;i--) s+=a[i]*m[n-i+1]; print s+0}' | grep . || echo 0) ))
    u='{}'; for f in "$AGYC/$pid.json" ${term:+"$AGYC/$term.json"}; do [ -f "$f" ] && [ "$(jq '.captured_at // 0' "$f" 2>/dev/null || echo 0)" -ge "$since" ] && { u=$(jq -c -f "$HERE/agy-session.jq" "$f" 2>/dev/null || echo '{}'); break; }; done
    # agy starts helper processes under the same name: only the ones in a terminal or with a snapshot are agents
    [ -z "$term" ] && [ "$u" = '{}' ] && continue
    ag=$(jq -c --argjson a "$ag" --argjson u "$u" --argjson pid "$pid" --arg term "$term" --arg cwd "$cwd" \
      '$a + [{agent:"agy"} + $u + {pid:$pid, terminal:($term | select(. != "") // null), cwd:($u.cwd // $cwd)}]' <<<null)
  done
  ls "$AGYC"/*.json >/dev/null 2>&1 && agacct=$(cat "$AGYC"/*.json | jq -c -f "$HERE/agy-session.jq" 2>/dev/null \
    | jq -s -c 'sort_by(.captured_at) | (last | .email) as $e | map(select(.email == $e and (.quota | length) > 0)) | last
        | if . then {email, plan, quota, at: .captured_at} else null end' 2>/dev/null || echo null)
fi
jq -n --argjson s "$out" --argjson rl "$rl" --argjson cx "$cx" --argjson cxa "$cxaccts" --argjson ag "$ag" --argjson aga "${agacct:-null}" --argjson now "$(date +%s)" --argjson agin "$agin" \
  --argjson accts "$accts" --argjson a1 "${acct1:-null}" '{now: $now, rateLimits: $rl, planAccount: $a1, accounts: $accts, sessions: $s, codex: $cx, codexAccounts: $cxa, agy: $ag, agyAccount: $aga, installed: {codex: (($cxa | length) > 0), agy: $agin}}'

