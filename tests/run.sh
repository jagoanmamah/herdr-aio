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

# --- the same for Codex and Antigravity (the functions of updater.sh, with a stand-in `codex --help`) ---
CXH=$TMP/cxhelp; printf '#!/bin/bash\ncat <<X\n  -c, --config <key=value>\n          Prefer\n  -i, --image <FILE>...\n  -m, --model <MODEL>\n  -s, --sandbox <SANDBOX_MODE>\n          - never:      Never ask\n      --search\n      --worktree\n      --no-daemon\nX\n' > "$CXH"; chmod +x "$CXH"
eval "$(sed -n '/^CX_DROP=/,/^restart_one()/p' aio-update/updater.sh | sed '$d')"
HERE=$PWD/aio-update; CODEX=$CXH
info() { jq -n --args '{foreground:{argv:$ARGS.positional}}' -- "$@"; }
is "codex: flags kept, prompt dropped" "'codex' 'resume' 'ID' '--no-daemon' '-s' 'read-only' '-c' 'a=\"b c\"' '--search'" "$(cx_resume_cmd "$(info codex --no-daemon -s read-only -c 'a="b c"' --search 'fix it')" ID 1)"
is "codex: resumed before, npm wrapper" "'codex' 'resume' 'ID' '-m' 'x' --no-daemon" "$(cx_resume_cmd "$(info node /x/codex.js resume OLD -m x)" ID 1)"
is "codex: image and worktree dropped" "'codex' 'resume' 'ID' '--model=x'" "$(cx_resume_cmd "$(info codex -i a.png b.png --model=x --worktree)" ID "")"
is "agy: flags kept, prompt and old conversation dropped" "'agy' '--conversation' 'c-1' '--model' 'm 1' '--sandbox'" "$(ag_resume_cmd "$(info agy --conversation old --model 'm 1' -i 'do it' --sandbox)" c-1)"
probe() { jq -n --arg a "$1" --arg b "$2" '[$a, $b]' | jq -f aio-update/probe.jq; }
L=$'\n'; F="${L}${L}  model · /path"   # screens as Codex 0.179 draws them
is "probe: example text only" true "$(probe "› old${L}› Ask Codex to do anything${F}${L}  ? for shortcuts" "› old${L}› x${F}${L}")"
is "probe: draft" false "$(probe "› halo${F}" "› halox${F}")"
is "probe: draft ending in an empty line" false "$(probe "› halo${L}  ${F}" "› halo${L}  x${F}")"
is "probe: cursor above more text" false "$(probe "› ${L}  more${F}" "› x${L}  more${F}")"
is "probe: an earlier message was x" false "$(probe "› x${L}${L}› halo${F}" "› x${L}${L}› halox${F}")"
is "probe: boxed input" true "$(probe "│ > Type here │${L}╰────╯" "│ > x │${L}╰────╯")"
is "probe: screen did not change" false "$(probe "busy" "busy")"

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

# --- Codex: plan limits from session files ---
lim() { jq -s -c -f aio-usage/codex-limits.jq; }
is "codex: both windows" '{"five_hour":{"used_percentage":12,"resets_at":900},"seven_day":{"used_percentage":40,"resets_at":9000},"limits_at":100}' "$(echo \
  '{"timestamp":"1970-01-01T00:01:40.123Z","payload":{"rate_limits":{"primary":{"used_percent":12,"window_minutes":300,"resets_at":900},"secondary":{"used_percent":40,"window_minutes":10080,"resets_at":9000}}}}' | lim)"
is "codex: weekly sent as primary" '{"seven_day":{"used_percentage":7,"resets_at":160},"limits_at":100}' "$(echo \
  '{"timestamp":"1970-01-01T00:01:40Z","payload":{"rate_limits":{"primary":{"used_percent":7,"window_minutes":10080,"resets_in_seconds":60},"secondary":null}}}' | lim)"
is "codex: no limits" null "$(echo '{"payload":{"rate_limits":null}}' | lim)"

# --- Codex accounts and Antigravity, in a home folder of their own with stand-in programs ---
X=$TMP/xhome; mkdir -p "$X/.local/bin" "$X/app/data" "$X/.codex/skills/mine" "$X/.codex/skills/.system"
ln -s "$PWD" "$X/app/mods"; echo 'model = "m"' > "$X/.codex/config.toml"; echo hi > "$X/.codex/AGENTS.md"
acc() { env -u HC_TERMINAL_ID HOME="$X" PATH="$X/.local/bin:$PATH" HERDR_APP_HOME="$X/app" bash aio-accounts/accounts.sh "$@"; }
W=$X/.codex-accounts/work
is "codex-init" true "$(acc codex-init "$W" share | jq .ok)"
is "codex-init shares config and own skills, no login" "AGENTS.md config.toml skills mine" "$(echo $(ls "$W") $(ls "$W/skills"))"
echo "{\"accounts\":[],\"codex\":{\"accounts\":[{\"name\":\"work\",\"dir\":\"$W\"}]}}" > "$X/app/data/aio-accounts.json"
is "codex-dirs" "default work" "$(echo $(acc codex-dirs | cut -f1))"
is "claude dirs stay as they were" "default" "$(echo $(acc dirs | cut -f1))"
J=$(printf '{"email":"a@b.c","https://api.openai.com/auth":{"chatgpt_plan_type":"plus"}}' | base64 | tr -d '\n=' | tr '+/' '-_')
echo "{\"tokens\":{\"id_token\":\"h.$J.s\",\"access_token\":\"SECRET\"}}" > "$W/auth.json"
is "codex login: email and plan only" '{"loggedIn":true,"email":"a@b.c","org":"plus"}' "$(acc codex-login "$W")"
is "codex not logged in" false "$(PATH=/usr/bin:/bin acc codex-login "$X/none" | jq .loggedIn)"
AG=$X/.gemini/antigravity-cli
is "agy-setup adds the statusLine" '{"ok":true}' "$(acc agy-setup)"
is "agy-setup never replaces one" true "$(acc agy-setup | jq 'has("error")')"
# stand-in agy: a shell under that name, so it is a real process called "agy"
ln -s /bin/bash "$X/.local/bin/agy"
cat > "$TMP/agy.sh" <<S
P='{"conversation_id":"c-1","conversation_title":"Fix login","version":"1.0.0","agent_state":"idle","email":"g@h.i","plan_tier":"Pro","context_window":{"total_input_tokens":900,"total_output_tokens":100,"context_window_size":10000,"used_percentage":28.4},"quota":{"g-weekly":{"remaining_fraction":0.6,"reset_time":"2030-01-01T00:00:00Z"},"off":{"remaining_fraction":0,"disabled":true}}}'
echo "\$P" | HOME="$X" HC_TERMINAL_ID=t9 sh -c 'bash "$PWD/aio-usage/agy-statusline.sh"' > "$TMP/line"
echo ready > "$TMP/ready"; read -r cmd < "$TMP/tty"; echo "\$cmd" > "$TMP/typed"
S
mkfifo "$TMP/tty"; HOME=$X "$X/.local/bin/agy" "$TMP/agy.sh" & AP=$!
for _ in $(seq 1 50); do [ -f "$TMP/ready" ] && break; sleep 0.1; done
is "agy status line" "ctx 28% · quota 40%" "$(cat "$TMP/line")"
is "agy snapshot knows its process and terminal" "[$AP,\"t9\"]" "$(jq -c '[.pid,.terminal]' "$AG/statusline-cache/$AP.json" 2>/dev/null)"
is "agy session" '["c-1","Fix login",1000,[{"id":"g-weekly","used_percentage":40,"resets_at":1893456000}]]' \
  "$(jq -c -f aio-usage/agy-session.jq "$AG/statusline-cache/$AP.json" | jq -c '[.sessionId,.title,.tokens,.quota]')"
# stand-in herdr-core with one terminal (t9) running that agy; it records what is typed
cat > "$X/.local/bin/herdr-core" <<S
#!/bin/bash
case "\$1" in
  ls) echo '{"terminals":[{"address":"t9","state":"live"}]}' ;;
  get) echo '{"address":"t9","state":"live","argv":["/bin/zsh"],"foreground":{"argv":["agy"],"pid":$AP},"status":{"state":"idle"},"labels":{"where":"s / t"}}' ;;
  read) if [ -f "$TMP/draft" ]; then echo "› halo\$(cat "$TMP/x" 2>/dev/null)"; elif [ -s "$TMP/x" ]; then echo '› x'; else echo '› Ask me'; fi; echo; echo '  model' ;;
  keys) case "\$3" in x) echo x > "$TMP/x" ;; backspace) rm -f "$TMP/x" ;; ctrl+c) rm -f "$TMP/draft" ;; esac ;;
  send) echo "\$3" >> "$TMP/sent"; [ "\$3" = /exit ] && echo /exit > "$TMP/tty"; true ;;
esac
S
chmod +x "$X/.local/bin/herdr-core"
is "accounts: agy login and agent" "[\"g@h.i\",\"Pro\",\"aio\",[\"t9\"]]" "$(acc status | jq -c '.agy | [.email,.org,.statusLine,[.agentList[] | select(.pid == '"$AP"') | .terminal]]')"
is "usage: agy agent and quota" '["t9",28.4,"g@h.i"]' "$(HOME=$X HERDR_APP_HOME=$X/app bash aio-usage/usage.sh | jq -c '[(.agy[] | select(.pid == '"$AP"') | .terminal, .ctxPct), .agyAccount.email]')"
cp "$AG/statusline-cache/$AP.json" "$TMP/snap"; jq -c '.captured_at = 1' "$TMP/snap" > "$AG/statusline-cache/$AP.json"
is "agy: a snapshot of an earlier process is ignored" "null unknown" "$(HOME=$X HERDR_APP_HOME=$X/app bash aio-usage/usage.sh | jq -r '.agy[] | select(.pid == '"$AP"') | .sessionId // null') $(eval "$(sed -n -e '/^AGY_CACHE=/p' -e '/^age_of()/p' -e '/^ag_snap()/,/^}/p' -e '/^ag_state()/,/^}/p' aio-update/updater.sh | sed "s|\$HOME|$X|")"; ag_state "$AP")"
cp "$TMP/snap" "$AG/statusline-cache/$AP.json"
touch "$TMP/draft"; HOME=$X HERDR_APP_HOME=$X/app bash aio-update/updater.sh restart t9 > "$TMP/out" 2>&1
is "agy with unsent text is left alone" "true no" "$(grep -q 'waiting: agent is unsent text' "$TMP/out" && echo true) $([ -f "$TMP/sent" ] && echo yes || echo no)"
rm -f "$TMP/draft"; HOME=$X HERDR_APP_HOME=$X/app bash aio-update/updater.sh restart t9 >/dev/null 2>&1; wait "$AP" 2>/dev/null
is "agy restart resumes the conversation" "/exit|cd $(printf %q "$PWD") && 'agy' '--conversation' 'c-1'" "$(paste -sd'|' "$TMP/sent")"

# the same for a Codex of the "work" account: a process called codex with a session file open in that folder
rm -f "$TMP/ready" "$TMP/sent"; ID=01234567-89ab-cdef-0123-456789abcdef; mkdir -p "$W/sessions/2026/01/01"
ln -s /bin/bash "$X/.local/bin/codex"
printf '%s\n' "exec 7>>'$W/sessions/2026/01/01/rollout-x-$ID.jsonl'; echo ready > '$TMP/ready'; read -r c < '$TMP/tty'" > "$TMP/codex.sh"
"$X/.local/bin/codex" "$TMP/codex.sh" & CP=$!
for _ in $(seq 1 50); do [ -f "$TMP/ready" ] && break; sleep 0.1; done
sed -i.bak -e "s/\"argv\":\[\"agy\"\],\"pid\":$AP/\"argv\":[\"codex\"],\"pid\":$CP/" -e 's#= /exit \]#= /quit ]#' "$X/.local/bin/herdr-core"
is "codex pid belongs to its account" "work" "$(acc codex-pids | awk -F'\t' -v p=$CP '$1 == p {print $2}')"
HOME=$X HERDR_APP_HOME=$X/app PATH="$X/.local/bin:$PATH" bash aio-update/updater.sh restart t9 >/dev/null 2>&1; wait "$CP" 2>/dev/null
is "codex restart keeps the account" "/quit|cd $(printf %q "$PWD") && CODEX_HOME=$(printf %q "$W") 'codex' 'resume' '$ID'" "$(paste -sd'|' "$TMP/sent" | sed 's/ --no-daemon//')"

# --- move a Claude agent to another account: a stand-in agent and two account folders ---
V=$TMP/vhome; mkdir -p "$V/.local/bin" "$V/app/data" "$V/.claude/sessions" "$V/.claude/projects/-w/memory" "$V/acc/b"; ln -s "$PWD" "$V/app/mods"
echo '{"accounts":[{"name":"b","dir":"'"$V"'/acc/b"},{"name":"c","dir":"'"$V"'/acc"}]}' > "$V/app/data/aio-accounts.json"
echo '{"oauthAccount":{"emailAddress":"b@x"}}' > "$V/acc/b/.claude.json"; echo i > "$V/.claude/projects/-w/memory/MEMORY.md"
sess() { echo "{\"pid\":$$,\"sessionId\":\"OLD-1\",\"cwd\":\"/w\",\"status\":\"$1\"}" > "$V/.claude/sessions/$$.json"; }
printf '%s\n' '{"sessionId":"OLD-1","text":"see /x/OLD-1/out.txt"}' '{"sessionId":"OLD-1"}' > "$V/.claude/projects/-w/OLD-1.jsonl"; cp "$V/.claude/projects/-w/OLD-1.jsonl" "$TMP/orig"
cat > "$V/.local/bin/herdr-core" <<S
#!/bin/bash
[ "\$1" = get ] && echo '{"argv":["/bin/zsh"],"foreground":{"argv":["claude","--model","opus","do it"],"pid":$$}}'; true
S
printf '#!/bin/bash\necho "  --model <model>  M"\n' > "$V/.local/bin/claude"; chmod +x "$V/.local/bin/"*
mv_() { HOME=$V HERDR_APP_HOME=$V/app PATH="$V/.local/bin:$PATH" bash aio-update/updater.sh move t1 "$1"; }
sess busy; is "move: waits for a busy agent" '{"wait":"busy"}' "$(mv_ b)"
sess idle; is "move: not to its own account" '{"error":"no_account"}' "$(mv_ default)"
is "move: not to a logged-out account" '{"error":"not_logged_in"}' "$(mv_ c)"
is "move: refusals copy nothing" "" "$(ls "$V/acc/b/projects" 2>/dev/null)"
out=$(mv_ b); N=$(jq -r .sessionId <<<"$out")
is "move: opens with the account, flags and memory" "[\"env\",\"CLAUDE_CONFIG_DIR=$V/acc/b\",\"claude\",\"--resume\",\"$N\",\"--model\",\"opus\",\"--append-system-prompt\"]" "$(jq -c '.argv[:-1]' <<<"$out")"
is "move: new id in the copy, paths kept" "$N $N see /x/OLD-1/out.txt" "$(echo $(jq -r .sessionId "$V/acc/b/projects/-w/$N.jsonl") $(jq -r '.text // empty' "$V/acc/b/projects/-w/$N.jsonl"))"
is "move: the original is untouched" "" "$(cmp "$TMP/orig" "$V/.claude/projects/-w/OLD-1.jsonl" 2>&1)"

# no session file open: taken from the folder only when there is no doubt
G=$TMP/guess; mkdir -p "$G/sessions/1" "$G/w"
( eval "$(sed -n -e '/^cx_file_id()/p' -e '/^cx_guess()/,/^}/p' aio-update/updater.sh)"
  cx_cwd() { [ "$1" = 5 ] && echo "$OTHER" || echo "$G/w"; }; age_of() { echo 60; }; cx_home() { echo "$G"; }; pgrep() { echo 4; echo 5; }; ps() { echo 1; }
  f() { echo "{\"payload\":{\"cwd\":\"$2\"}}" > "$G/sessions/1/rollout-x-0000000$1-89ab-cdef-0123-456789abcdef.jsonl"; }
  OTHER=/else; f 1 "$G/w"; f 2 /else; echo "one=$(cx_guess 4)"
  OTHER=$G/w; echo "shared=$(cx_guess 4)"; OTHER=/else; f 3 "$G/w"; echo "two=$(cx_guess 4)" ) > "$TMP/guess.out"
is "codex session: only when unambiguous" "one=00000001-89ab-cdef-0123-456789abcdef shared= two=" "$(echo $(cat "$TMP/guess.out"))"

# --- aio-accounts: tab names, aio-usage: prices ---
cp aio-accounts/tab-names.js "$TMP/tab-names.mjs"; cp ../tests/tab-names.mjs "$TMP/t.mjs"
cp aio-usage/quota.js "$TMP/quota.mjs"; cp ../tests/quota.mjs "$TMP/q.mjs"
node "$TMP/q.mjs" || fails=$((fails + 1))
mkdir "$TMP/mv"; cp aio-usage/*.js "$TMP/mv/"; node ../tests/move.mjs "$TMP/mv" || fails=$((fails + 1))
mkdir "$TMP/cw"; cp aio-usage/*.js "$TMP/cw/"; node ../tests/context.mjs "$TMP/cw" || fails=$((fails + 1))
mkdir "$TMP/pr" "$TMP/pa"; cp aio-repos/*.js "$TMP/pr/"; cp aio-accounts/*.js "$TMP/pa/"; node ../tests/panels.mjs "$TMP/pr" "$TMP/pa" || fails=$((fails + 1))
note() { jq -c --arg m /m --arg file "from file" -f aio-update/moved-note.jq <<<"$1" | jq -c 'map(gsub("This conversation was moved[^\\n]*"; "NOTE"))'; }
is "moved note: added" '["claude","--append-system-prompt","NOTE"]' "$(note '["claude"]')"
is "moved note: joins your own text" '["claude","--append-system-prompt","mine\n\nNOTE","--model","opus"]' "$(note '["claude","--append-system-prompt","mine","--model","opus"]')"
is "moved note: joins --flag=text" '["claude","--append-system-prompt","mine\n\nNOTE","-x"]' "$(note '["claude","--append-system-prompt=mine","-x"]')"
is "moved note: takes the text of a file" '["claude","--append-system-prompt","from file\n\nNOTE","-x"]' "$(note '["claude","--append-system-prompt-file","p.md","-x"]')"
is "moved note: once" '["claude","--append-system-prompt","NOTE"]' "$(note '["claude","--append-system-prompt","This conversation was moved here from another Claude account of the same user. X"]')"
R='{"type":"assistant","message":{"id":"1","usage":{"input_tokens":5}}}'; B='{"subtype":"compact_boundary"}'
is "context: summarized after the last reply" true "$(printf '%s\n' "$B" "$R" "$B" | jq -s -f aio-usage/session-usage.jq | jq .compacted)"
is "context: a reply after the summary counts again" false "$(printf '%s\n' "$B" "$R" | jq -s -f aio-usage/session-usage.jq | jq .compacted)"
cp aio-usage/prices.js "$TMP/prices.mjs"; cp ../tests/prices.mjs "$TMP/p.mjs"
node "$TMP/p.mjs" || fails=$((fails + 1))
node "$TMP/t.mjs" || fails=$((fails + 1))
for f in */*.sh; do bash -n "$f" || fails=$((fails + 1)); done
echo; [ $fails -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
