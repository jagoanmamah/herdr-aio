#!/usr/bin/env bash
# Tests for the rules behind the AIO mods. Needs bash, jq, git, node. Works in a temp folder only.
cd "$(dirname "$0")/../mods" || exit 1
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
fails=0
is() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1"; echo "  want: $2"; echo "  got:  $3"; fails=$((fails + 1)); fi; }

# --- aio-update: the resume command ---
HELP='Options:
  --add-dir <directories...>            More directories
  -c, --continue                        Continue
  -d, --debug [filter]                  Debug
                                        --model <x> in a description is not a flag line
  --allowedTools, --allowed-tools <tools...>
  --fork-session                        Fork
  --model <model>                       Model
  -r, --resume [value]                  Resume
  --session-id <uuid>                   Id
  --verbose                             Verbose'
FLAGS=$(jq -R -s -c -f aio-update/claude-flags.jq <<<"$HELP")
is "flags from --help" '{"--add-dir":"many","-c":"bool","--continue":"bool","-d":"opt","--debug":"opt","--allowedTools":"many","--allowed-tools":"many","--fork-session":"bool","--model":"one","-r":"opt","--resume":"opt","--session-id":"one","--verbose":"bool"}' "$FLAGS"
resume() { local f=${F:-$FLAGS}; jq -n --args '{foreground:{argv:$ARGS.positional}}' -- "$@" | jq -r --arg sid S --argjson flags "$f" -f aio-update/resume-args.jq; }
is "plain" "'claude' '--resume' 'S'" "$(resume claude)"
is "first prompt is not sent again" "'claude' '--resume' 'S'" "$(resume claude 'fix the bug')"
is "prompt after a switch" "'claude' '--verbose' '--resume' 'S'" "$(resume claude --verbose 'fix it')"
is "prompt after a value" "'claude' '--model' 'opus' '--resume' 'S'" "$(resume claude --model opus 'fix it')"
is "prompt after --" "'claude' '--resume' 'S'" "$(resume claude -- --model)"
is "many values, = form" "'claude' '--add-dir' 'a' 'b' '--model=opus' '--resume' 'S'" "$(resume claude --add-dir a b --model=opus)"
is "session flags dropped" "'claude' '--model' 'opus' '--resume' 'S'" "$(resume claude --session-id X --fork-session -r old --model opus -c)"
is "--resume=id dropped" "'claude' '--resume' 'S'" "$(resume claude --resume=old)"
is "unknown flag keeps its value" "'claude' '--new' 'v' '--resume' 'S'" "$(resume claude --new v)"
is "no help text" "'claude' '--model' 'opus' '--resume' 'S'" "$(F='{}' resume claude --model opus 'fix it')"

# --- aio-update: unsent text in the input box ---
RULE='────────────────────────────'; box() { printf '%s\n' "$RULE" 'old output' "$RULE" "$@" "$RULE" '  ctx 1%' | jq -R -s -r -f aio-update/input-box.jq; }
is "empty box" "" "$(box '❯ ')"
is "empty box, hard space" "" "$(box $'❯\xc2\xa0')"
is "draft" "fix it" "$(box '❯ fix it')"
is "draft on two lines" "one   two" "$(box '❯ one' '  two')"
is "shell mode counts as text" "! ls" "$(box '! ls')"
is "no box on screen" "" "$(echo 'hello' | jq -R -s -r -f aio-update/input-box.jq)"

# --- aio-usage: plan limits ---
snap() { jq -c --argjson prev "$2" --arg e "$3" --argjson now 200 -f aio-usage/snapshot.jq <<<"$1" | jq -c '[.limits_at, .account_email]'; }
I='{"cost":{"total_api_duration_ms":5},"rate_limits":{"five_hour":{"used_percentage":9,"resets_at":99},"seven_day":{"used_percentage":1,"resets_at":999}}}'
P=$(jq -c '. + {captured_at:100, limits_at:100, account_email:"a"}' <<<"$I")
is "first snapshot" '[200,"b"]' "$(snap "$I" null b)"
is "refresh after /login keeps the old login" '[100,"a"]' "$(snap "$I" "$P" b)"
is "a window that expired is not a reply" '[100,"a"]' "$(snap "$(jq -c 'del(.rate_limits.five_hour)' <<<"$I")" "$P" b)"
is "a reply moves both" '[200,"b"]' "$(snap "$(jq -c '.cost.total_api_duration_ms = 6' <<<"$I")" "$P" b)"
is "no limits yet" '[null,"b"]' "$(snap '{"cost":{}}' null b)"
is "newest reply of the current login wins" '{"p":100,"limits_at":800}' "$(printf '%s\n' \
  '{"rate_limits":{"p":96},"captured_at":900,"limits_at":100,"account_email":"a"}' \
  '{"rate_limits":{"p":100},"captured_at":800,"limits_at":800,"account_email":"a"}' \
  '{"rate_limits":{"p":7},"captured_at":999,"account_email":"b"}' | jq -s -c --arg e a -f aio-usage/limits.jq)"

# --- aio-usage: claude mcp list ---
is "mcp names and states" "plugin:ctx:srv remote connected|Gmail connector auth|files local failed" "$(printf '%s\n' 'Checking MCP server health…' '' \
  'plugin:ctx:srv: https://x/mcp (HTTP) - ✔ Connected' 'claude.ai Gmail: https://y - ! Needs authentication' \
  'files: npx -y srv - --root /a: b - ✘ Failed to connect' | jq -R -s -r -f aio-usage/mcp-list.jq | jq -r 'map("\(.name) \(.kind) \(.state)") | join("|")')"

# --- aio-repos: real repositories ---
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t
R=$TMP/r; git init -q "$R"; echo 1 > "$R/a"; git -C "$R" add a; git -C "$R" commit -qm 1
for c in new same gone dirty; do git clone -q "$R" "$TMP/$c"; done
echo 2 > "$R/a"; git -C "$R" commit -qam 2
git -C "$TMP/same" pull -q; git -C "$TMP/gone" remote set-url origin "$TMP/nowhere"; echo x > "$TMP/dirty/a"
out=$(bash aio-repos/repos.sh sync "$TMP/new" "$TMP/same" "$TMP/gone" "$TMP/dirty")
is "sync results" "updated uptodate failed skipped" "$(jq -r '[.pull[].result] | join(" ")' <<<"$out")"
is "failed fetch gives its reason" true "$(jq '.pull[2].reason | startswith("fatal:")' <<<"$out")"
is "status is from after the pull" 0 "$(jq '.repos[0].behind' <<<"$out")"
git -C "$TMP/same" worktree add -q -b wt "$TMP/wt" 2>/dev/null
for i in $(seq 1 40); do git -C "$R" branch "b$i"; done
out=$(bash aio-repos/repos.sh fetch "$TMP/same" "$TMP/wt" "$TMP/gone")
is "worktrees are fetched once, both get the result" "gone=false same=true wt=true" "$(jq -r '[.fetch[] | "\(.path | split("/") | last)=\(.ok)"] | sort | join(" ")' <<<"$out")"
touch -t 202001010000 "$TMP/same/.git/index"; touch "$TMP/same/a"; b=$(ls -lT "$TMP/same/.git/index" 2>/dev/null || ls -l --full-time "$TMP/same/.git/index")
bash aio-repos/repos.sh status "$TMP/same" >/dev/null
is "status leaves the index alone" "$b" "$(ls -lT "$TMP/same/.git/index" 2>/dev/null || ls -l --full-time "$TMP/same/.git/index")"

# --- aio-update: updating AIO itself, in a Herdr home of its own ---
H=$TMP/home; mkdir -p "$H/mods/aio-x" "$H/data"; U=$TMP/up; mkdir -p "$U/mods/aio-x"; git init -q -b main "$U"
echo old > "$U/mods/aio-x/main.js"; git -C "$U" add .; git -C "$U" commit -qm old
self() { HERDR_APP_HOME=$H AIO_REPO="file://$U" bash aio-update/updater.sh self-update; }
self >/dev/null; is "self-update installs" old "$(cat "$H/mods/aio-x/main.js")"
echo newer > "$H/mods/aio-x/main.js"; mv "$U" "$U.off"; out=$(self)
is "offline: says so" true "$(jq 'has("error")' <<<"$out")"
is "offline: installed mods untouched" newer "$(cat "$H/mods/aio-x/main.js")"

# --- aio-accounts: tab names, aio-usage: prices ---
cp aio-accounts/tab-names.js "$TMP/tab-names.mjs"; cp ../tests/tab-names.mjs "$TMP/t.mjs"
cp aio-usage/quota.js "$TMP/quota.mjs"; cp ../tests/quota.mjs "$TMP/q.mjs"
node "$TMP/q.mjs" || fails=$((fails + 1))
cp aio-usage/prices.js "$TMP/prices.mjs"; cp ../tests/prices.mjs "$TMP/p.mjs"
node "$TMP/p.mjs" || fails=$((fails + 1))
node "$TMP/t.mjs" || fails=$((fails + 1))
for f in */*.sh; do bash -n "$f" || fails=$((fails + 1)); done
echo; [ $fails -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
