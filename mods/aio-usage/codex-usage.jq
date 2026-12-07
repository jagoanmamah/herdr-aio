# Slurped lines of a Codex rollout-*.jsonl -> usage summary. Tolerant: fields may be missing.
def num: if type == "number" then . else 0 end;
. as $all
| ([$all[] | select(.type == "session_meta") | .payload][0] // {}) as $meta
| ([$all[] | select(.type == "turn_context") | .payload.model // empty] | last) as $model
| ([$all[] | select(.type == "event_msg" and .payload.type == "token_count")] | last | .payload // {}) as $tc
| ($tc.info.total_token_usage // {}) as $tot
| ($tc.info.last_token_usage // {}) as $last
| {
    sessionId: ($meta.id // null), cwd: ($meta.cwd // null), model: $model,
    tokens: {
      input: (($tot.input_tokens | num) - ($tot.cached_input_tokens | num)),
      cached: ($tot.cached_input_tokens | num),
      output: ($tot.output_tokens | num),
      reasoning: ($tot.reasoning_output_tokens | num),
      total: (($tot.total_tokens | num) as $t | if $t > 0 then $t else ($tot.input_tokens | num) + ($tot.output_tokens | num) end)
    },
    context: ($last.input_tokens | num),
    contextWindow: ($tc.info.model_context_window // null),
    rateLimits: ($tc.rate_limits // null),
    messages: ([$all[] | select(.type == "event_msg" and .payload.type == "token_count")] | length)
  }
