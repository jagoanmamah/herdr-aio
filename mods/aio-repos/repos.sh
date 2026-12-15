#!/usr/bin/env bash
# Backend of the aio-repos Herdr mod. All output is JSON.
#   repos.sh scan <depth> <root>...      git repositories under the roots (skips node_modules, vendor, ...)
#   repos.sh status <repo>...            branch, uncommitted files, ahead/behind upstream (as of the last fetch), state
#   repos.sh fetch <repo>...             git fetch (parallel, 4 at a time, 60 s each), then status
#   repos.sh pull <repo>...              fast-forward to the fetched upstream (git merge --ff-only @{upstream}, no
#                                        network: run fetch first), only on clean repos with an upstream; one result per repo
#   repos.sh sync <repo>...              fetch, pull, then status; a repo whose fetch failed is "failed", not "uptodate"
# Never merges, rebases, stashes or resets.
set -uo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
# status must not take index.lock: an agent may be committing in the same repo
export GIT_OPTIONAL_LOCKS=0
export GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh -o BatchMode=yes -o ConnectTimeout=10}"
command -v jq >/dev/null || { echo '{"error":"jq is not installed"}'; exit 0; }

j() { jq -Rn --arg v "$1" '$v'; }   # JSON string

status_one() {   # repo -> one JSON object
  local r=$1 branch upstream ab ahead=0 behind=0 dirty untracked state="" gd
  [ -d "$r" ] || { printf '{"path":%s,"missing":true}\n' "$(j "$r")"; return; }
  gd=$(git -C "$r" rev-parse --git-dir 2>/dev/null) || { printf '{"path":%s,"notRepo":true}\n' "$(j "$r")"; return; }
  case "$gd" in /*) ;; *) gd="$r/$gd" ;; esac
  branch=$(git -C "$r" symbolic-ref --short -q HEAD || echo "")
  upstream=$(git -C "$r" rev-parse --abbrev-ref -q '@{upstream}' 2>/dev/null || echo "")
  if [ -n "$upstream" ]; then
    ab=$(git -C "$r" rev-list --left-right --count 'HEAD...@{upstream}' 2>/dev/null || echo "0 0")
    ahead=${ab%%[[:space:]]*}; behind=${ab##*[[:space:]]}
  fi
  dirty=$(git -C "$r" status --porcelain=v1 --untracked-files=no 2>/dev/null | wc -l | tr -d ' ')
  untracked=$(git -C "$r" ls-files --others --exclude-standard 2>/dev/null | head -1000 | wc -l | tr -d ' ')
  [ -d "$gd/rebase-merge" ] || [ -d "$gd/rebase-apply" ] && state="rebase"
  [ -f "$gd/MERGE_HEAD" ] && state="merge"
  [ -f "$gd/CHERRY_PICK_HEAD" ] && state="cherry-pick"
  local fetched=0; [ -f "$gd/FETCH_HEAD" ] && fetched=$(stat -f %m "$gd/FETCH_HEAD" 2>/dev/null || stat -c %Y "$gd/FETCH_HEAD" 2>/dev/null || echo 0)
  local last; last=$(git -C "$r" log -1 --format=%ct 2>/dev/null || echo 0)
  jq -cn --arg path "$r" --arg branch "$branch" --arg upstream "$upstream" --arg state "$state" \
    --argjson ahead "${ahead:-0}" --argjson behind "${behind:-0}" --argjson dirty "${dirty:-0}" \
    --argjson untracked "${untracked:-0}" --argjson fetched "${fetched:-0}" --argjson last "${last:-0}" \
    '{path:$path, branch:(if $branch=="" then null else $branch end), detached:($branch==""),
      upstream:(if $upstream=="" then null else $upstream end), ahead:$ahead, behind:$behind,
      dirty:$dirty, untracked:$untracked, state:(if $state=="" then null else $state end),
      fetchedAt:$fetched, lastCommitAt:$last}'
}

cmd_status() { for r in "$@"; do status_one "$r"; done | jq -s -c --argjson now "$(date +%s)" '{checked_at:$now, repos:.}'; }

cmd_scan() {
  local depth=$1; shift
  for root in "$@"; do
    [ -d "$root" ] || continue
    find "$root" -maxdepth "$depth" \( -name node_modules -o -name vendor -o -name .venv -o -name dist -o -name build -o -name .next -o -name Pods \) -prune -o \
      \( -name .git \( -type d -o -type f \) -print \) 2>/dev/null | sed 's#/\.git$##'
  done | sort -u | jq -R -s -c 'split("\n") | map(select(length > 0)) | {repos: .}'
}

fetch_one() {
  local r=$1 err code to=()
  # a 60 s limit when a timeout tool exists (macOS has none before 15; coreutils names it gtimeout)
  if command -v timeout >/dev/null; then to=(timeout 60); elif command -v gtimeout >/dev/null; then to=(gtimeout 60); fi
  err=$("${to[@]}" git -C "$r" fetch --quiet --prune 2>&1); code=$?
  if [ $code -eq 0 ]; then
    jq -cn --arg p "$r" '{path:$p, ok:true}'
  else
    [ $code -eq 124 ] && err="timed out after 60 s"
    # the first fatal:/error: line says why; else the last line
    err=$( { printf '%s\n' "$err" | grep -m1 -E '^(fatal|error):' || printf '%s\n' "$err" | grep -v '^[[:space:]]*$' | tail -1; } | cut -c1-160)
    jq -cn --arg p "$r" --arg e "${err:-git fetch failed (exit $code)}" '{path:$p, ok:false, error:$e}'
  fi
}
export -f fetch_one
# Worktrees of one repository share their refs: two fetches at once fail with "cannot lock ref". So each
# repository is fetched once and the result counts for all its worktrees.
fetch_all() {
  local r map results
  map=$(for r in "$@"; do
    jq -cn --arg p "$r" --arg c "$(git -C "$r" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || echo "$r")" '{path:$p, common:$c}'
  done | jq -s -c 'group_by(.common) | map({first: .[0].path, paths: map(.path)})')
  results=$(jq -j '.[] | .first + "\u0000"' <<<"$map" | xargs -0 -n1 -P4 bash -c 'fetch_one "$0"' | jq -s -c '.')
  jq -c --argjson res "$results" '[.[] | .first as $f | .paths[] as $p | $res[] | select(.path == $f) | .path = $p]' <<<"$map"
}
cmd_fetch() {
  local results; results=$(fetch_all "$@")
  cmd_status "$@" | jq -c --argjson f "$results" '. + {fetch:$f}'
}

cmd_sync() {
  local fetched pulled
  fetched=$(fetch_all "$@"); pulled=$(FETCHED="$fetched" cmd_pull "$@")
  cmd_status "$@" | jq -c --argjson f "$fetched" --argjson p "$pulled" '. + {fetch:$f} + $p'
}

cmd_pull() {   # FETCHED: results of the fetch just done, if any
  for r in "$@"; do
    local s; s=$(status_one "$r")
    if [ "$(jq -r '.upstream // empty' <<<"$s")" = "" ]; then jq -cn --arg p "$r" '{path:$p, result:"skipped", reason:"no upstream"}'; continue; fi
    if [ "$(jq -r '.dirty' <<<"$s")" != "0" ]; then jq -cn --arg p "$r" '{path:$p, result:"skipped", reason:"uncommitted changes"}'; continue; fi
    if [ -n "$(jq -r '.state // empty' <<<"$s")" ]; then jq -cn --arg p "$r" '{path:$p, result:"skipped", reason:"rebase/merge in progress"}'; continue; fi
    local ferr; ferr=$(jq -r --arg p "$r" '.[] | select(.path == $p and (.ok | not)) | .error' <<<"${FETCHED:-[]}")
    if [ -n "$ferr" ]; then jq -cn --arg p "$r" --arg e "$ferr" '{path:$p, result:"failed", reason:$e}'; continue; fi
    local before after out
    before=$(git -C "$r" rev-parse HEAD 2>/dev/null)
    if out=$(git -C "$r" merge --ff-only --quiet '@{upstream}' 2>&1); then
      after=$(git -C "$r" rev-parse HEAD 2>/dev/null)
      if [ "$before" = "$after" ]; then jq -cn --arg p "$r" '{path:$p, result:"uptodate"}'
      else jq -cn --arg p "$r" --argjson n "$(git -C "$r" rev-list --count "$before..$after")" '{path:$p, result:"updated", commits:$n}'; fi
    else
      jq -cn --arg p "$r" --arg e "$( { printf '%s\n' "$out" | grep -m1 -E '^(fatal|error):' || printf '%s\n' "$out" | grep -v '^[[:space:]]*$' | tail -1; } | cut -c1-160)" '{path:$p, result:"failed", reason:$e}'
    fi
  done | jq -s -c '{pull:.}'
}

case "${1:-}" in
  scan) shift; cmd_scan "$@" ;;
  status) shift; cmd_status "$@" ;;
  fetch) shift; cmd_fetch "$@" ;;
  pull) shift; cmd_pull "$@" ;;
  sync) shift; cmd_sync "$@" ;;
  *) echo '{"error":"usage: repos.sh scan <depth> <root>... | status|fetch|pull|sync <repo>..."}' ;;
esac
