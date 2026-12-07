# Input: slurped JSONL lines of one Claude Code transcript (main or sub-agent).
# Output: per-model token totals (deduplicated by message id) + the last main-chain context size.
[ .[] | select(.type == "assistant" and .message.usage != null and .message.id != null) ]
| (map(select(.isSidechain != true)) | last) as $last
| (group_by(.message.id) | map(last)) as $msgs
| {
    model: ($last.message.model // null),
    context: (if $last then ($last.message.usage | (.input_tokens // 0) + (.cache_read_input_tokens // 0) + (.cache_creation_input_tokens // 0)) else 0 end),
    messages: ($msgs | length),
    byModel: ($msgs | group_by(.message.model + "|" + (.message.usage.speed // "standard")) | map({
      model: .[0].message.model,
      speed: (.[0].message.usage.speed // "standard"),
      input: (map(.message.usage.input_tokens // 0) | add),
      output: (map(.message.usage.output_tokens // 0) | add),
      cacheRead: (map(.message.usage.cache_read_input_tokens // 0) | add),
      cacheWrite5m: (map(.message.usage | (.cache_creation.ephemeral_5m_input_tokens // (if .cache_creation then 0 else (.cache_creation_input_tokens // 0) end))) | add),
      cacheWrite1h: (map(.message.usage.cache_creation.ephemeral_1h_input_tokens // 0) | add)
    }))
  }
