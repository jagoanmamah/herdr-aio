# Status JSON -> snapshot. $now, $e: login email now, $prev: this session's previous snapshot or null.
# limits_at / account_email = when and for which login the limits were received. They move only when a reply came
# in (API time or a limit changed); a plain refresh, also one after /login, keeps the previous ones.
# A window that disappears (Claude Code drops it after its reset) is not a reply.
def moved($w): .rate_limits[$w] != null and .rate_limits[$w] != $prev.rate_limits[$w];
(.rate_limits != null and ($prev.rate_limits == null or moved("five_hour") or moved("seven_day")
  or .cost.total_api_duration_ms != $prev.cost.total_api_duration_ms)) as $new
| . + {captured_at: $now}
    + (if $new or $prev.rate_limits == null
       then {limits_at: (if $new then $now else null end), account_email: ($e | select(. != "") // null)}
       else {limits_at: ($prev.limits_at // $prev.captured_at), account_email: $prev.account_email} end)
