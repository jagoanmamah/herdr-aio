# Slurped "token_count" lines of Codex rollout files -> plan limits in the Claude shape, or null:
#   {five_hour: {used_percentage, resets_at}, seven_day: {...}, limits_at}
# Which window is which comes from its length (some plans have only a weekly one, sent as "primary").
def epoch: if type == "string" then (sub("\\.[0-9]+"; "") | try fromdateiso8601 catch null) else null end;
def win($at): if (.used_percent | type) != "number" then empty else
  {minutes: .window_minutes, used_percentage: .used_percent,
   resets_at: (.resets_at // (if .resets_in_seconds and $at then $at + .resets_in_seconds else null end))} end;
[ .[] | select(.payload.rate_limits != null) | (.timestamp | epoch) as $at | .payload.rate_limits
  | ([(.primary // {} | win($at) | . + {slot: "five_hour"}), (.secondary // {} | win($at) | . + {slot: "seven_day"})]
     | map({key: (if .minutes == null then .slot elif .minutes >= 1440 then "seven_day" else "five_hour" end),
            value: {used_percentage, resets_at}}) | from_entries) as $w
  | select($w != {}) | $w + {limits_at: $at} ]
| sort_by(.limits_at // 0) | last // null
