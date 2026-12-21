#!/usr/bin/env bash
# Plan limits straight from Anthropic (the same numbers as Claude Code's /usage), for accounts whose sessions are idle:
# the statusLine only gets rate_limits with a reply, so an idle account kept showing numbers from days ago.
#   live-limits.sh <config dir> [max age seconds, default 180]
# Writes <config dir>/statusline-cache/_live.json in the statusline snapshot shape; limits.jq takes the newest limits_at.
# Uses the account's own OAuth access token from the Keychain (as Claude Code stores it), sent only to api.anthropic.com.
# It never refreshes the token: an expired one is skipped (the statusline snapshots stay the source) until Claude Code
# refreshes it itself. Failures keep the previous file.
set -uo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
CDIR="${1:?config dir}"; MAXAGE="${2:-180}"
command -v jq >/dev/null && command -v curl >/dev/null && command -v security >/dev/null || exit 0
CACHE="$CDIR/statusline-cache"; mkdir -p "$CACHE"
stamp="$CACHE/.live-try"
now=$(date +%s)
if [ -f "$stamp" ]; then
  last=$(stat -f %m "$stamp" 2>/dev/null || echo 0)
  [ $((now - last)) -lt "$MAXAGE" ] && exit 0
fi
touch "$stamp"

# Keychain service name: ~/.claude -> "Claude Code-credentials", else suffixed with sha256(dir)[0:8]
if [ "$CDIR" = "$HOME/.claude" ]; then svc="Claude Code-credentials"; cfg="$HOME/.claude.json"
else svc="Claude Code-credentials-$(printf %s "$CDIR" | shasum -a 256 | cut -c1-8)"; cfg="$CDIR/.claude.json"; fi
cred=$(security find-generic-password -s "$svc" -w 2>/dev/null) || exit 0
tok=$(jq -r --argjson now "$now" '.claudeAiOauth | select(.accessToken and ((.expiresAt // 0) / 1000 > $now + 60)) | .accessToken' <<<"$cred" 2>/dev/null)
unset cred
[ -n "$tok" ] || exit 0

body=$(curl -s -f -m 8 https://api.anthropic.com/api/oauth/usage \
  -H "Authorization: Bearer $tok" -H "anthropic-beta: oauth-2025-04-20" -H "Content-Type: application/json" 2>/dev/null) || exit 0
unset tok
email=$(jq -r '.oauthAccount.emailAddress // empty' "$cfg" 2>/dev/null)
tmp="$CACHE/._live.$$"
jq -c --argjson now "$now" --arg e "$email" '
  def ts: if type == "string" then (sub("\\.[0-9]+"; "") | sub("\\+00:00$"; "Z") | fromdateiso8601) else null end;
  def win: if . == null or (.utilization | type) != "number" then null
           else {used_percentage: .utilization, resets_at: (.resets_at | ts)} end;
  (.five_hour | win) as $h | (.seven_day | win) as $w
  | if $w == null then error("no weekly window") else
    {source: "live", captured_at: $now, limits_at: $now, account_email: ($e | select(. != "") // null),
     rate_limits: ({seven_day: $w} + (if $h then {five_hour: $h} else {} end))} end
' <<<"$body" > "$tmp" 2>/dev/null && mv -f "$tmp" "$CACHE/_live.json"
rm -f "$tmp"
