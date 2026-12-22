# Input: slurped JSONL lines of one Claude Code transcript (main or sub-agent).
# Output: per-model token totals (deduplicated by message id) + the last main-chain context size.
# compacted: the conversation was summarized after its last reply, so that context size no longer holds
([to_entries[] | select(.value.type == "assistant" and .value.message.usage != null and .value.isSidechain != true) | .key] | last // -1) as $reply
| any(to_entries[]; .key > $reply and .value.subtype == "compact_boundary") as $compacted
| [ .[] | select(.type == "assistant" and .message.usage != null and .message.id != null) ]
| (map(select(.isSidechain != true)) | last) as $last
| (group_by(.message.id) | map(last)) as $msgs
| {
    model: ($last.message.model // null),
    context: (if $last then ($last.message.usage | (.input_tokens // 0) + (.cache_read_input_tokens // 0) + (.cache_creation_input_tokens // 0)) else 0 end),
    compacted: $compacted,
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
