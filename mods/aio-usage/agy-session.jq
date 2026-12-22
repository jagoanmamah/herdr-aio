# One agy statusline snapshot -> the shape the Usage tab shows.
{agent: "agy", pid, terminal, cwd, version, captured_at, email, plan: .plan_tier,
 sessionId: ((.conversation_id // .session_id // "") | select(. != "") // null), title: .conversation_title,
 model: (.model.display_name // .model.id), state: .agent_state,
 waiting: (.tool_confirmation_pending // false), queued: (.pending_input_count // 0),
 tokens: ((.context_window.total_input_tokens // 0) + (.context_window.total_output_tokens // 0)),
 ctxPct: .context_window.used_percentage, ctxSize: (.context_window.context_window_size // 0),
 cost: .cost.total_usd, subagents: ([.subagents[]? | select(.status == "running")] | length),
 # every quota bucket agy reports, as percent used; the ids are its own
 quota: (.captured_at as $at | [.quota // {} | to_entries[] | select(.value.disabled != true and (.value.remaining_fraction | type) == "number")
   | {id: .key, used_percentage: ((1 - .value.remaining_fraction) * 100),
      resets_at: ((.value.reset_time | strings | sub("\\.[0-9]+"; "") | try fromdateiso8601 catch null)
        // (if .value.reset_in_seconds then $at + .value.reset_in_seconds else null end))}])}
