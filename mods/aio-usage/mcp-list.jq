# Raw output of `claude mcp list` -> [{name, kind, state, detail}]. A line is "<name>: <target> - <mark> <status>";
# names can hold colons ("plugin:<plugin>:<server>"), so the name ends at the first ": ".
split("\n")
| map(capture("^(?<name>.+?): (?<target>.*?) - (?<status>(✔|✓|!|⊘|✗|✘).*)$"))
| map({
    name: (.name | sub("^claude\\.ai "; "")),
    kind: (if (.name | startswith("claude.ai ")) then "connector"
           elif (.target | test("\\((HTTP|SSE)\\)$")) then "remote" else "local" end),
    state: (.status | if test("Connected") then "connected"
            elif test("[Aa]uthenticat") then "auth"
            elif test("Disabled") then "disabled"
            elif test("Failed|✗|✘") then "failed" else "unknown" end),
    detail: (.status | sub("^[^A-Za-z]+"; ""))
  })
