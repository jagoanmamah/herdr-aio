# Slurped statusline-cache snapshots of one account -> its plan limits, or null. --arg e: email logged in now.
# Newest reply wins (limits_at), not newest write: an idle session rewrites its old numbers every minute.
# Only snapshots of the current login count; unstamped ones only while none is stamped.
map(select(.rate_limits != null))
| (if any(.account_email != null) then map(select(.account_email == $e)) else . end)
| map(. + {limits_at: (.limits_at // .captured_at)})
| sort_by(.limits_at) | last
| if . then .rate_limits + {limits_at} else null end
